<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from "vue";
import { useRouter } from "vue-router";
import LibraryOverview from "../../components/Library/LibraryOverview.vue";
import { useTemplates } from "../../composables/useTemplates";
import { useGroupTemplates } from "../../composables/useGroupTemplates";
import { useCollection, expandedTags as expanded, seedTemplate, libraryError } from "./collection";
import CategoryBranch from "../../components/Library/CategoryBranch.vue";
import CategoryPanel from "../../components/Library/CategoryPanel.vue";
import CategoryTag from "../../components/Library/CategoryTag.vue";
import EmptyState from "../../components/ui/EmptyState.vue";
import Icon from "../../components/ui/Icon.vue";
import { useCategories } from "../../composables/useCategories";
import { useActivities } from "../../composables/useActivities";
import { useDismiss } from "../../composables/useDismiss";
import { useListReorder } from "../../composables/useListReorder";
import { vGridAnchor } from "../../composables/gridPlacement";
import {
  applyMoveInMemory,
  currentSlot,
  nudgeSlot,
  pickSlotFromDrag,
  slotEq,
  type DropSlot,
} from "../../lib/categories/drag";
import { buildCategoryTree, descendantIds } from "../../lib/categories/nest";
import { tagUsage } from "../../lib/categories/usage";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { editorMotionCssVars } from "../../lib/motion/editorMotion";
import { tagDeletedText, tagDeleteReach } from "../../lib/categories/deleteReach";
import { showDeleted } from "../../composables/deleteToast";
import type { RowBand } from "../../lib/layout/listOrder";
import { GRID_PX } from "../../lib/layout/grid";
import {
  applyUsageFilter,
  defaultSelectedColours,
  emptyUsageFilter,
  type UsageFilterState,
} from "../../lib/filter/usageFilter";
import {
  aoDurationMinutes,
  aoLocalTimeLabels,
  isDotUtc,
  utcIsoToLocalParts,
} from "../../lib/timeline/aoInterval";
import type { ActivityObject } from "../../lib/models/types";
import type { Category } from "../../lib/models/types";

const router = useRouter();
const { load, tree, categories, create, update, remove, move, error } =
  useCategories();
const { activities, load: loadActivities } = useActivities();

const treeCardRef = ref<HTMLElement | null>(null);
const treeScrollRef = ref<HTMLElement | null>(null);
const panelDockRef = ref<HTMLElement | null>(null);
const { selected, adding, begin } = useCollection("categories", treeScrollRef);
const { templates, load: loadTemplates } = useTemplates();
const { allMembers } = useGroupTemplates();
const members = ref<Awaited<ReturnType<typeof allMembers>>>([]);
const openId = computed(() => categories.value.find(c => c.uuid === selected.value)?.id ?? null);
async function createTag(name: string) {
  try {
    const tag = await create({ name });
    selected.value = tag.uuid;
    await nextTick();
    treeScrollRef.value?.querySelector(`[data-cat-id="${tag.id}"]`)?.scrollIntoView({ block: "nearest" });
  } catch (e) { libraryError(e); }
}

function makeTemplate() {
  seedTemplate(openId.value);
  void router.push("/library/templates");
}
const usageOpen = ref<Record<number, boolean>>({});
const filterOpen = ref<number | null>(null);
const filters = reactive<Record<number, UsageFilterState>>({});
/** Live activities on each tag, and with nested tags. */
const usage = computed(() => tagUsage(activities.value, tree.value));
const { effectiveReduce } = useReduceMotion();
const treeMotion = computed(() => editorMotionCssVars(effectiveReduce.value));

function usageRows(id: number): ActivityObject[] {
  return activities.value.filter((a) => a.category_ids.includes(id));
}
const skipAsk = ref(false);
const askSkip = ref(false);
const jumpAsk = ref<{ id: number; x: number; y: number; trigger: HTMLElement } | null>(null);
const jumpAskEl = ref<HTMLElement | null>(null);
const askDismiss = useDismiss({
  inside: target => !!jumpAskEl.value?.contains(target),
  dismiss: by => closeAsk(by === "key"),
  stop: true,
});
const colourPickFor = ref<number | null>(null);


let expandSnap: { id: number; open: boolean } | null = null;
let indentPx = GRID_PX;
let ghostWidth = 0;
/** Where the last press on a grip started, for the sideways travel that picks a level (Q7). */
let pressX = 0;

// The drag (V3.4 T55: the shared `useListReorder`); the tree passes its own slots, with parents.
const reorder = useListReorder<DropSlot>({
  root: treeScrollRef,
  area: treeCardRef,
  rowSelector: "[data-cat-row]",
  rowId: (el) => Number(el.dataset.catId),
  current: (id) => currentSlot(categories.value, id),
  slotAt: tagSlotAt,
  eq: slotEq,
  commit: commitMove,
  measure: captureMetrics,
  guideGap: GRID_PX,
  landing: pillRect,
  onStart: collapseMover,
  onEnd: restoreMover,
});
const { movingId, previewSlot, ghost, insertLine, rowStyle } = reorder;
/** The tag the ghost copies. */
const ghostTag = computed(() => {
  const g = ghost.value;
  return g ? (categories.value.find((c) => c.id === g.id) ?? null) : null;
});
const destination = computed(() => {
  const slot = previewSlot.value;
  if (!slot || !ghostTag.value || slot.parentId === ghostTag.value.parent_id) return "";
  if (slot.parentId == null) return "Top level";
  const parent = categories.value.find(c => c.id === slot.parentId);
  return parent ? `Under ${parent.name}` : "";
});

function onDocColourDown(e: PointerEvent) {
  if (colourPickFor.value == null) return;
  const t = e.target;
  if (t instanceof Element && t.closest("[data-colour-pick]")) return;
  colourPickFor.value = null;
}

onMounted(() => {
  void load();
  void loadActivities();
  void loadTemplates();
  void allMembers().then(rows => { members.value = rows; }).catch(libraryError);
  reorder.listen(true);

  document.addEventListener("pointerdown", onDocColourDown, true);
});
onUnmounted(() => {
  reorder.stop();

  document.removeEventListener("pointerdown", onDocColourDown, true);
  askDismiss.listen(false);
});

const displayTree = computed(() => {
  const mid = movingId.value;
  const s = previewSlot.value;
  if (mid == null || s == null) return tree.value;
  return buildCategoryTree(
    applyMoveInMemory(categories.value, mid, s.parentId, s.beforeId),
  );
});

function closeAsk(restoreFocus = false) {
  askDismiss.listen(false);
  if (restoreFocus) jumpAsk.value?.trigger.focus();
  jumpAsk.value = null;
}

function onUsageRow(id: number, e: MouseEvent) {
  if (skipAsk.value) {
    jumpAo(id);
    return;
  }
  const dock = panelDockRef.value?.getBoundingClientRect();
  const trigger = e.currentTarget;
  if (!dock || !(trigger instanceof HTMLElement)) return;
  // Enter and Space dispatch a click at (0, 0), even far down a scrolled list.
  const row = e.detail === 0 ? trigger.getBoundingClientRect() : null;
  askSkip.value = false;
  jumpAsk.value = {
    id, trigger,
    x: (row?.left ?? e.clientX) - dock.left,
    y: (row ? row.top + row.height / 2 : e.clientY) - dock.top,
  };
  askDismiss.listen(true);
  void nextTick(() => {
    jumpAskEl.value?.scrollIntoView({ block: "nearest" });
    if (row) jumpAskEl.value?.querySelector("input")?.focus({ preventScroll: true });
  });
}

function confirmAsk() {
  const ask = jumpAsk.value;
  if (!ask) return;
  if (askSkip.value) skipAsk.value = true;
  closeAsk();
  jumpAo(ask.id);
}

const openCat = computed(() => {
  const id = openId.value;
  if (id == null || movingId.value != null) return null;
  return categories.value.find((c) => c.id === id) ?? null;
});

function isExpanded(id: number): boolean {
  if (movingId.value === id) return false;
  // A folded tag opens while the dragged tag would drop into it, so its row stays in view.
  if (movingId.value != null && previewSlot.value?.parentId === id) return true;
  return expanded.value[id] !== false;
}

function toggleExpand(id: number, e: Event) {
  e.stopPropagation();
  if (movingId.value != null) return;
  expanded.value = { ...expanded.value, [id]: !isExpanded(id) };

}

function isOpen(id: number): boolean {
  if (movingId.value != null) return !!destination.value && previewSlot.value?.parentId === id;
  return openId.value === id;
}

function togglePanel(cat: Category) {
  if (movingId.value != null) return;
  selected.value = openId.value === cat.id ? undefined : cat.uuid;
  if (selected.value) initUsageFilter(cat);
}

/** First open of a tag's usage: default filter from the colours in use. */
function initUsageFilter(cat: Category) {
  const rows = usageRows(cat.id);
  if (!filters[cat.id]) {
    filters[cat.id] = {
      ...emptyUsageFilter(),
      selectedColours: defaultSelectedColours(
        cat.colour,
        rows.map((r) => r.colour ?? ""),
      ),
    };
  }
}

const filterDefaultColours = computed(() => {
  const cat = openCat.value;
  if (!cat) return [];
  return defaultSelectedColours(
    cat.colour,
    usageRows(cat.id).map((r) => r.colour ?? ""),
  );
});

function filteredUsage(id: number): ActivityObject[] {
  const rows = usageRows(id);
  const f = filters[id];
  if (!f) return rows;
  return applyUsageFilter(rows, f);
}

function prettyDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  if (!y || !m || !d) return iso;
  return `${d}/${m}/${y}`;
}

function usageRow(ao: ActivityObject): {
  duration: string;
  time: string;
  date: string;
} {
  const parts = utcIsoToLocalParts(ao.start_at);
  const labels = aoLocalTimeLabels(ao.start_at, ao.end_at);
  const date = prettyDate(parts.date);
  if (isDotUtc(ao.start_at, ao.end_at)) {
    return { duration: "Event", time: labels.start_time, date };
  }
  const dur = aoDurationMinutes(ao.start_at, ao.end_at);
  return {
    duration: formatUsageMinutes(dur),
    time: `${labels.start_time}–${labels.end_time}`,
    date,
  };
}

function formatUsageMinutes(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (m === 0) return `${h} h`;
  return `${h} h ${String(m).padStart(2, "0")} min`;
}

function jumpAo(id: number) {
  void router.push({ path: "/", query: { ao: String(id) } });
}

function applyFilter(id: number) {
  filterOpen.value = null;
  const cat = categories.value.find((c) => c.id === id);
  if (cat) initUsageFilter(cat);
}

function captureMetrics() {
  const root = treeScrollRef.value;
  const rows = reorder.layoutRows();
  const firstX = (depth: number) => {
    const row = root?.querySelector<HTMLElement>(`[data-cat-depth="${depth}"]`);
    return rows.get(Number(row?.dataset.catId))?.x;
  };
  const d0 = firstX(0);
  const d1 = firstX(1);
  indentPx = d1 != null && d0 != null ? Math.max(GRID_PX, d1 - d0) : GRID_PX;
}

/** A dragged tag's children fold away while it moves; they come back as they were. */
function collapseMover(id: number) {
  expandSnap = { id, open: expanded.value[id] !== false };
  expanded.value = { ...expanded.value, [id]: false };
}

function restoreMover(id: number) {
  const snap = expandSnap;
  expandSnap = null;
  if (snap != null && snap.id === id) expanded.value = { ...expanded.value, [id]: snap.open };
}

/** A drop: the new parent opens so the tag stays in view; then the move is saved. */
function commitMove(id: number, slot: DropSlot) {
  if (slot.parentId != null) expanded.value = { ...expanded.value, [slot.parentId]: true };
  void move(id, slot.parentId, slot.beforeId);
}

function collectRowBands(): RowBand[] {
  const root = treeScrollRef.value;
  if (!root) return [];
  const out: RowBand[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("[data-cat-row]")) {
    if (el.closest("[inert]")) continue;
    const id = Number(el.dataset.catId);
    if (!Number.isFinite(id)) continue;
    const r = el.getBoundingClientRect();
    out.push({ id, top: r.top, bottom: r.bottom });
  }
  return out;
}

function tagSlotAt(e: PointerEvent, mid: number): DropSlot {
  return pickSlotFromDrag({
    cats: categories.value,
    moverId: mid,
    rows: collectRowBands(),
    y: e.clientY,
    dx: e.clientX - pressX,
    indentPx,
  });
}

function pillRect(id: number): DOMRect | null {
  const scroll = treeScrollRef.value;
  const row = scroll?.querySelector<HTMLElement>(
    `[data-cat-row][data-cat-id="${id}"]`,
  );
  const pill = row?.querySelector<HTMLElement>(".tag-btn");
  return (pill ?? row)?.getBoundingClientRect() ?? null;
}

/** ↑ / ↓ on a tag's grip: one place among its siblings, the rows springing; focus stays on it. */
async function onTagNudge(cat: Category, dir: 1 | -1) {
  const slot = nudgeSlot(categories.value, cat.id, dir);
  if (!slot || movingId.value != null) return;
  await reorder.animate(() => move(cat.id, slot.parentId, slot.beforeId));
  treeScrollRef.value
    ?.querySelector<HTMLElement>(`[data-cat-row][data-cat-id="${cat.id}"] [data-row-grip]`)
    ?.focus();
}

function onTagPointerDown(cat: Category, e: PointerEvent) {
  const grip = e.currentTarget as HTMLElement;
  const pill = pillRect(cat.id);
  if (!pill || movingId.value != null) return;
  const handle = grip.getBoundingClientRect();
  pressX = e.clientX;
  ghostWidth = pill.width;
  reorder.press(cat.id, e, { left: handle.left - pill.width, top: e.clientY + GRID_PX * 1.5 });
}

watch(openCat, (cat) => {
  closeAsk();
  if (cat) initUsageFilter(cat);
}, { immediate: true });

/** What deleting the open tag reaches past itself (T57 Q4): nested tags, activities that lose it. */
const openDeleteReach = computed(() => {
  const cat = openCat.value;
  if (!cat) return null;
  const ids = new Set([cat.id, ...descendantIds(categories.value, cat.id)]);
  const affected = (row: { category_ids: number[] }) => row.category_ids.some(id => ids.has(id));
  return tagDeleteReach(ids.size - 1, usage.value.family[cat.id] ?? 0,
    templates.value.filter(affected).length, members.value.filter(affected).length);
});

/** The tick on the panel's trash (T57): the panel closes, the tag and its nested tags go, a toast says so. */
async function deleteTag(id: number) {
  const cat = categories.value.find((c) => c.id === id);
  const nested = descendantIds(categories.value, id).length;
  if (openId.value === id) selected.value = undefined;
  await remove(id);
  showDeleted(tagDeletedText(cat?.name ?? "", nested));
}
</script>

<template>
  <section class="page">
    <div ref="treeCardRef" class="tree-card">
      <header class="tree-head">Tags</header>
      <p v-if="error" class="err error-line">{{ error }}</p>
      <div class="card-body">
        <div ref="treeScrollRef" class="tree-scroll panel-scroll">
          <EmptyState v-if="displayTree.length === 0">No tags yet.</EmptyState>
          <ul class="tree" :style="treeMotion">
            <CategoryBranch
              v-for="node in displayTree"
              :key="node.category.id"
              :node="node"
              :depth="0"
              :moving-id="movingId"
              :is-open="isOpen"
              :is-expanded="isExpanded"
              :row-style="rowStyle"
              :usage="usage"
              @toggle-expand="toggleExpand"
              @toggle-panel="togglePanel"
              @tag-pointer-down="onTagPointerDown"
              @nudge="onTagNudge"
            />
          </ul>
          <div
            v-if="insertLine"
            class="insert-line"
            :style="{
              top: `${insertLine.top}px`,
              left: `calc(${insertLine.left}px + var(--u-4))`,
            }"
          >
            <span v-if="destination">{{ destination }}</span>
          </div>
        </div>

      </div>
      <footer class="tree-foot">
        <button type="button" class="btn" @click="begin">
          <span class="create-label"><Icon name="plus" />Create Tag</span>
        </button>
      </footer>
    </div>

    <div
      v-if="openCat && !adding"
      class="panel-layer panel-scroll"
    >
      <div ref="panelDockRef" class="panel-dock">
        <CategoryPanel
          :category="openCat"
          :filters="filters"
          :default-colours="filterDefaultColours"
          :usage-open="usageOpen"
          :filter-open="filterOpen"
          :colour-pick-for="colourPickFor"
          :filtered-usage="filteredUsage"
          :usage-row="usageRow"
          @toggle-panel="togglePanel"
          @make-template="makeTemplate"
          @update-name="(id, name) => update(id, { name })"
          @update-colour="
            (id, hex) => {
              void update(id, { colour: hex });
              colourPickFor = null;
            }
          "
          @toggle-usage="
            (id) => {
              usageOpen[id] = !usageOpen[id];
              if (!usageOpen[id] && filterOpen === id) filterOpen = null;
            }
          "
          @toggle-filter="(id) => (filterOpen = filterOpen === id ? null : id)"
          @filter-apply="applyFilter"
          @update-filter="(id, f) => (filters[id] = f)"
          @usage-row="onUsageRow"
          :delete-reach="openDeleteReach"
          @delete="deleteTag"
          @toggle-colour-pick="
            colourPickFor = colourPickFor === $event ? null : $event
          "
        />
        <div
          v-if="jumpAsk"
          ref="jumpAskEl"
          v-grid-anchor="{ align: 'start', point: jumpAsk }"
          class="jump-ask surface-float"
          role="group"
          aria-label="Show on canvas?"
        >
          <p class="jump-ask-title">Show on canvas?</p>
          <label class="jump-ask-skip">
            <input v-model="askSkip" type="checkbox" />
            Redirect without asking
          </label>
          <div class="jump-ask-actions">
            <button type="button" class="btn" @click="closeAsk(true)">
              Cancel
            </button>
            <button type="button" class="btn emphasis" @click="confirmAsk">
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
    <LibraryOverview v-else :key="String(adding)" collection="Tags" :adding="adding" :count="categories.length"
      :detail="tree.length + ' top level · ' + (categories.length - tree.length) + ' nested'"
      @cancel="adding = false" @create="createTag">
      <button type="button" class="btn" @click="begin"><Icon name="plus" />Create Tag</button>
    </LibraryOverview>
    <Teleport to="body">
      <div
        v-if="ghost"
        class="cat-ghost"
        aria-hidden="true"
        :style="{ left: `${ghost.x}px`, top: `${ghost.y}px`, '--chip-width': `${ghostWidth}px` }"
      >
        <CategoryTag :name="ghostTag?.name ?? ''" :colour="ghostTag?.colour ?? null" />
        <Icon name="grip" />
      </div>
    </Teleport>

  </section>
</template>

<style scoped src="../../styles/shared/actions.css"></style>
<style scoped src="../../styles/shared/library.css"></style>

<style scoped>
.tree { padding: 0; margin: 0; list-style: none; container-type: inline-size; }
.tree-scroll { padding-left: var(--gap); }
/* Centre the visible plus and lettering, allowing for the icon's inset and the type baseline. */
.create-label {
  display: inline-flex;
  align-items: center;
  gap: var(--gap);
  transform: translate(-2px, -1px);
}
.panel-layer { container-type: size; }
.insert-line { right: var(--u-3); }
.insert-line::after { display: none; }
.insert-line::before {
  left: 0;
  width: var(--gap);
  height: var(--gap);
  margin-top: 0;
  transform: translateY(-50%);
  border: 2px solid var(--color-accent);
  background: var(--color-surface);
}
.insert-line span {
  position: absolute;
  bottom: var(--gap);
  left: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--size-label);
  font-weight: 700;
}
.jump-ask {
  position: absolute;
  z-index: 6;
  width: 192px;
  padding: var(--u-1);
}
.jump-ask-title {
  margin: 0 0 8px;
  font-size: var(--size-body);
  font-weight: 700;
  color: var(--color-text);
}
.jump-ask-skip {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  margin: 0 0 var(--u-1);
  font-size: var(--size-body);
  color: var(--color-text-muted);
}
.jump-ask-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--u-1);
}


</style>

<style>
.cat-ghost {
  position: fixed;
  z-index: 40;
  pointer-events: none;
  display: flex;
  align-items: center;
  gap: var(--gap);
  padding: var(--gap);
  margin: calc(-1 * var(--gap));
  background: var(--color-bg);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.cat-ghost .cat-tag { max-width: var(--chip-width); }
</style>
