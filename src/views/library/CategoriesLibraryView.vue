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
import CategoryBranch from "../../components/Library/CategoryBranch.vue";
import CategoryPanel from "../../components/Library/CategoryPanel.vue";
import CategoryTag from "../../components/Library/CategoryTag.vue";
import EmptyState from "../../components/ui/EmptyState.vue";
import Icon from "../../components/ui/Icon.vue";
import { useCategories } from "../../composables/useCategories";
import { useActivities } from "../../composables/useActivities";
import { useListReorder } from "../../composables/useListReorder";
import { gridOrigin, vGridAnchor, vGridBlock } from "../../composables/gridPlacement";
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
import { tagDeletedText, tagDeleteReach } from "../../lib/categories/deleteReach";
import { showDeleted } from "../../composables/deleteToast";
import { lineAtOrBefore } from "../../lib/layout/grid";
import type { RowBand } from "../../lib/layout/listOrder";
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
const cardBodyRef = ref<HTMLElement | null>(null);
const treeScrollRef = ref<HTMLElement | null>(null);
const panelDockRef = ref<HTMLElement | null>(null);
const expanded = ref<Record<number, boolean>>({});
const openId = ref<number | null>(null);
const usageOpen = ref<Record<number, boolean>>({});
const filterOpen = ref<number | null>(null);
const filters = reactive<Record<number, UsageFilterState>>({});
/** Live activities on each tag, and with nested tags. */
const usage = computed(() => tagUsage(activities.value, tree.value));

function usageRows(id: number): ActivityObject[] {
  return activities.value.filter((a) => a.category_ids.includes(id));
}
const skipAsk = ref(false);
const askSkip = ref(false);
const jumpAsk = ref<{ id: number; x: number; y: number } | null>(null);
const jumpAskEl = ref<HTMLElement | null>(null);
const colourPickFor = ref<number | null>(null);
const connector = ref<{
  d: string;
  width: number;
  height: number;
} | null>(null);
const panelTop = ref(2);

let expandSnap: { id: number; open: boolean } | null = null;
let indentPx = 28;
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
  landing: pillRect,
  onStart: collapseMover,
  onEnd: restoreMover,
  onFrame: syncChrome,
});
const { movingId, previewSlot, ghost, insertLine, rowStyle } = reorder;
/** The tag the ghost copies. */
const ghostTag = computed(() => {
  const g = ghost.value;
  return g ? (categories.value.find((c) => c.id === g.id) ?? null) : null;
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
  reorder.listen(true);
  window.addEventListener("resize", syncChrome);
  document.addEventListener("pointerdown", onDocColourDown, true);
});
onUnmounted(() => {
  reorder.stop();
  window.removeEventListener("resize", syncChrome);
  document.removeEventListener("pointerdown", onDocColourDown, true);
  document.removeEventListener("pointerdown", onAskOutside, true);
});

const displayTree = computed(() => {
  const mid = movingId.value;
  const s = previewSlot.value;
  if (mid == null || s == null) return tree.value;
  return buildCategoryTree(
    applyMoveInMemory(categories.value, mid, s.parentId, s.beforeId),
  );
});

function usageLabel(id: number): string {
  const n = usage.value.own[id] ?? 0;
  const nested = usage.value.family[id] ?? n;
  return `${n} on tag · ${nested} with nested`;
}


function closeAsk() {
  jumpAsk.value = null;
  document.removeEventListener("pointerdown", onAskOutside, true);
}

function onAskOutside(e: PointerEvent) {
  const el = jumpAskEl.value;
  if (el && e.target instanceof Node && el.contains(e.target)) return;
  closeAsk();
}

function onUsageRow(id: number, e: MouseEvent) {
  if (skipAsk.value) {
    jumpAo(id);
    return;
  }
  const dock = panelDockRef.value?.getBoundingClientRect();
  if (!dock) return;
  askSkip.value = false;
  jumpAsk.value = {
    id,
    x: e.clientX - dock.left,
    y: e.clientY - dock.top,
  };
  void nextTick(() =>
    document.addEventListener("pointerdown", onAskOutside, true),
  );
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
  void nextTick(syncChrome);
}

function isOpen(id: number): boolean {
  if (movingId.value != null) return false;
  return openId.value === id;
}

async function togglePanel(cat: Category) {
  if (movingId.value != null) return;
  if (openId.value === cat.id) {
    openId.value = null;
    void nextTick(syncChrome);
    return;
  }
  openId.value = cat.id;
  initUsageFilter(cat);
  await nextTick();
  syncChrome();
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
  let d0: number | null = null;
  let d1: number | null = null;
  const root = treeScrollRef.value;
  for (const [id, p] of reorder.layoutRows()) {
    const depth = Number(
      root
        ?.querySelector(`[data-cat-row][data-cat-id="${id}"]`)
        ?.getAttribute("data-cat-depth") ?? 0,
    );
    if (depth === 0 && d0 == null) d0 = p.x;
    if (depth === 1 && d1 == null) d1 = p.x;
  }
  indentPx = d1 != null && d0 != null ? Math.max(16, d1 - d0) : 28;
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
  const pill = grip.closest("[data-cat-row]")?.querySelector<HTMLElement>(".tag-btn");
  pressX = e.clientX;
  reorder.press(cat.id, e, pill ?? grip);
}

function syncConnector() {
  const id = openId.value;
  const body = cardBodyRef.value;
  const scroll = treeScrollRef.value;
  const dock = panelDockRef.value;
  if (id == null || movingId.value != null || !body || !scroll || !dock) {
    connector.value = null;
    return;
  }
  const row = scroll.querySelector<HTMLElement>(
    `[data-cat-row][data-cat-id="${id}"]`,
  );
  const handle = row?.querySelector<HTMLElement>(".grip");
  const name = dock.querySelector<HTMLElement>("[data-name-row]");
  if (!row || !handle || !name) {
    connector.value = null;
    return;
  }
  const a = handle.getBoundingClientRect();
  const clip = scroll.getBoundingClientRect();
  if (a.bottom < clip.top || a.top > clip.bottom) {
    connector.value = null;
    return;
  }
  const panel = dock.getBoundingClientRect();
  if (
    a.left >= panel.left &&
    a.right <= panel.right &&
    a.top >= panel.top &&
    a.bottom <= panel.bottom
  ) {
    connector.value = null;
    return;
  }
  const n = name.getBoundingClientRect();
  const o = body.getBoundingClientRect();
  const startX = a.right - o.left;
  const startY = a.top + a.height / 2 - o.top;
  const endX = panel.left - o.left;
  const endY = n.top + n.height / 2 - o.top;
  const gutterX = Math.max(startX, endX - 10);
  const d =
    Math.abs(startY - endY) < 2
      ? `M ${startX} ${startY} H ${endX}`
      : `M ${startX} ${startY} H ${gutterX} V ${endY} H ${endX}`;
  connector.value = { d, width: o.width, height: o.height };
}

/** The usage list's top margin + 7 rows of 24px (CategoryPanel.vue `.usage`). */
const USAGE_LIST_RESERVE_PX = 8 + 7 * 24;

function panelMaxHeight(): number {
  const dock = panelDockRef.value;
  if (!dock) return 280;
  const usage = dock.querySelector<HTMLElement>(".usage");
  const dockH = dock.getBoundingClientRect().height;
  const usageH = usage?.getBoundingClientRect().height ?? 0;
  return dockH - usageH + USAGE_LIST_RESERVE_PX;
}

function syncPanelFollow() {
  const id = openId.value;
  const body = cardBodyRef.value;
  const scroll = treeScrollRef.value;
  if (id == null || movingId.value != null || !body || !scroll) {
    panelTop.value = 2;
    return;
  }
  const bodyBox = body.getBoundingClientRect();
  const clip = scroll.getBoundingClientRect();
  const minTop = 2;
  const maxTop = Math.max(minTop, bodyBox.height - panelMaxHeight());
  const row = scroll.querySelector<HTMLElement>(
    `[data-cat-row][data-cat-id="${id}"]`,
  );
  if (!row) {
    panelTop.value = minTop;
    return;
  }
  const r = row.getBoundingClientRect();
  let next: number;
  if (r.bottom < clip.top) next = minTop;
  else if (r.top > clip.bottom) next = maxTop;
  else next = r.top - bodyBox.top;
  // Its top rounds down to a grid line; the clamp stays as it was (V3.2 T25 CHK-3).
  const top = Math.min(maxTop, Math.max(minTop, next));
  panelTop.value = lineAtOrBefore(bodyBox.top + top, gridOrigin(body).y) - bodyBox.top;
}

function syncChrome() {
  syncPanelFollow();
  syncConnector();
}

function onTreeScroll() {
  syncChrome();
}

watch(openCat, async () => {
  closeAsk();
  await nextTick();
  syncChrome();
});

/** What deleting the open tag reaches past itself (T57 Q4): nested tags, activities that lose it. */
const openDeleteReach = computed(() => {
  const cat = openCat.value;
  if (!cat) return null;
  return tagDeleteReach(descendantIds(categories.value, cat.id).length, usage.value.family[cat.id] ?? 0);
});

/** The tick on the panel's trash (T57): the panel closes, the tag and its nested tags go, a toast says so. */
async function deleteTag(id: number) {
  const cat = categories.value.find((c) => c.id === id);
  const nested = descendantIds(categories.value, id).length;
  if (openId.value === id) openId.value = null;
  await remove(id);
  showDeleted(tagDeletedText(cat?.name ?? "", nested));
}
</script>

<template>
  <section class="page">
    <div
      ref="treeCardRef"
      v-grid-block
      class="tree-card"
    >
      <header class="tree-head">Tags</header>
      <p v-if="error" class="err error-line">{{ error }}</p>
      <div ref="cardBodyRef" class="card-body">
        <div ref="treeScrollRef" class="tree-scroll" @scroll="onTreeScroll">
          <EmptyState v-if="displayTree.length === 0">No tags yet.</EmptyState>
          <ul class="tree">
            <CategoryBranch
              v-for="node in displayTree"
              :key="node.category.id"
              :node="node"
              :depth="0"
              :moving-id="movingId"
              :is-open="isOpen"
              :is-expanded="isExpanded"
              :row-style="rowStyle"
              :usage-label="usageLabel"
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
              left: `${insertLine.left}px`,
              width: `${insertLine.width}px`,
            }"
          />
        </div>
        <svg
          v-if="connector"
          class="connector"
          :viewBox="`0 0 ${connector.width} ${connector.height}`"
          :width="connector.width"
          :height="connector.height"
          aria-hidden="true"
        >
          <path
            :d="connector.d"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="square"
            stroke-linejoin="miter"
          />
        </svg>
        <div
          v-if="openCat"
          class="panel-layer"
          :style="{ top: `${panelTop}px` }"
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
                void nextTick(syncChrome);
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
          >
            <p class="jump-ask-title">Show on canvas?</p>
            <label class="jump-ask-skip">
              <input v-model="askSkip" type="checkbox" />
              Redirect without asking
            </label>
            <div class="jump-ask-actions">
              <button type="button" class="jump-ask-btn" @click="closeAsk">
                Cancel
              </button>
              <button type="button" class="jump-ask-btn ok" @click="confirmAsk">
                OK
              </button>
            </div>
          </div>
          </div>
        </div>
      </div>
      <footer class="tree-foot">
        <button type="button" class="btn primary" @click="create({})">
          <Icon name="plus" />Add tags
        </button>
      </footer>
    </div>

    <Teleport to="body">
      <div
        v-if="ghost"
        class="cat-ghost"
        :style="{ left: `${ghost.x}px`, top: `${ghost.y}px` }"
      >
        <CategoryTag :name="ghostTag?.name ?? ''" :colour="ghostTag?.colour ?? null" />
      </div>
    </Teleport>

  </section>
</template>

<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped src="../../styles/shared/library.css"></style>

<style scoped>
/* The tag status panel is 19 squares, so its usage rows show the full time range (T25 CHK-15). */
.panel-layer {
  --panel-w: 304px;
}
.tree {
  list-style: none;
  margin: 0;
  padding: 0 0 0 var(--u-2);
}
.connector {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 2;
  color: var(--color-border);
  overflow: visible;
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
.jump-ask-btn {
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: var(--color-bg);
  color: var(--color-text);
  font: inherit;
  font-size: var(--size-body);
  height: var(--control-h);
  padding: 0 var(--u-1);
  cursor: pointer;
}
.jump-ask-btn.ok {
  background: var(--color-accent);
  color: var(--color-on-accent);
}

</style>

<style>
.cat-ghost {
  position: fixed;
  z-index: 40;
  pointer-events: none;
  margin: 0;
}
</style>
