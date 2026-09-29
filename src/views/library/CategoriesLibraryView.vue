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
import { useCategories } from "../../composables/useCategories";
import {
  applyMoveInMemory,
  CATEGORY_DRAG_THRESHOLD_PX,
  currentSlot,
  pickSlotFromPointer,
  slotDepth,
  slotEq,
  type DropSlot,
  type HitZone,
  type RowBox,
} from "../../lib/categories/drag";
import { buildCategoryTree, type CategoryTreeNode } from "../../lib/categories/nest";
import {
  listActivitiesByCategory,
  listCategoryActivityJoins,
} from "../../lib/db/activities";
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
import {
  prefersReducedMotion,
  runSpringFrameLoop,
  SPRING_DIRECT,
  SpringValue,
} from "../../lib/timeline/spring";
import type { ActivityObject } from "../../lib/models/types";
import type { Category } from "../../lib/models/types";

const router = useRouter();
const { load, tree, categories, create, update, remove, move, error } =
  useCategories();

const treeCardRef = ref<HTMLElement | null>(null);
const cardBodyRef = ref<HTMLElement | null>(null);
const treeScrollRef = ref<HTMLElement | null>(null);
const panelDockRef = ref<HTMLElement | null>(null);
const expanded = ref<Record<number, boolean>>({});
const openId = ref<number | null>(null);
const usageOpen = ref<Record<number, boolean>>({});
const filterOpen = ref<number | null>(null);
const filters = reactive<Record<number, UsageFilterState>>({});
const usages = reactive<Record<number, ActivityObject[]>>({});
const ownUse = ref<Record<number, number>>({});
const familyUse = ref<Record<number, number>>({});
const skipAsk = ref(false);
const askSkip = ref(false);
const jumpAsk = ref<{ id: number; x: number; y: number } | null>(null);
const jumpAskEl = ref<HTMLElement | null>(null);
const pendingDelete = ref<number | null>(null);
const colourPickFor = ref<number | null>(null);
const movingId = ref<number | null>(null);
const previewSlot = ref<DropSlot | null>(null);
const ghost = ref<{
  x: number;
  y: number;
  name: string;
  colour: string | null;
} | null>(null);
const offsets = reactive<Record<number, { x: number; y: number }>>({});
const insertLine = ref<{ top: number; left: number; width: number } | null>(
  null,
);
const connector = ref<{
  d: string;
  width: number;
  height: number;
} | null>(null);
const panelTop = ref(2);

type Press = { id: number; x: number; y: number; ox: number; oy: number };
let press: Press | null = null;
let expandSnap: { id: number; open: boolean } | null = null;
let indentPx = 28;
let rowH = 36;
const springs = new Map<number, { x: SpringValue; y: SpringValue }>();
let stopSprings: (() => void) | null = null;
let stopGhostSpring: (() => void) | null = null;
let settling = false;

function onDocColourDown(e: PointerEvent) {
  if (colourPickFor.value == null) return;
  const t = e.target;
  if (t instanceof Element && t.closest("[data-colour-pick]")) return;
  colourPickFor.value = null;
}

onMounted(() => {
  void load();
  void loadTagCounts();
  window.addEventListener("pointermove", onWinMove);
  window.addEventListener("pointerup", onWinUp);
  window.addEventListener("pointercancel", onWinUp);
  window.addEventListener("keydown", onKey);
  window.addEventListener("resize", syncChrome);
  document.addEventListener("pointerdown", onDocColourDown, true);
});
onUnmounted(() => {
  window.removeEventListener("pointermove", onWinMove);
  window.removeEventListener("pointerup", onWinUp);
  window.removeEventListener("pointercancel", onWinUp);
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("resize", syncChrome);
  document.removeEventListener("pointerdown", onDocColourDown, true);
  document.removeEventListener("pointerdown", onAskOutside, true);
  stopSprings?.();
  stopGhostSpring?.();
});

const displayTree = computed(() => {
  const mid = movingId.value;
  const s = previewSlot.value;
  if (mid == null || s == null) return tree.value;
  return buildCategoryTree(
    applyMoveInMemory(categories.value, mid, s.parentId, s.beforeId),
  );
});

async function loadTagCounts() {
  const joins = await listCategoryActivityJoins();
  const own = new Map<number, Set<number>>();
  for (const row of joins) {
    let set = own.get(row.category_id);
    if (!set) {
      set = new Set();
      own.set(row.category_id, set);
    }
    set.add(row.activity_id);
  }
  const ownOut: Record<number, number> = {};
  const famOut: Record<number, number> = {};
  function walk(node: CategoryTreeNode): Set<number> {
    const set = new Set(own.get(node.category.id) ?? []);
    for (const child of node.children) {
      for (const id of walk(child)) set.add(id);
    }
    ownOut[node.category.id] = own.get(node.category.id)?.size ?? 0;
    famOut[node.category.id] = set.size;
    return set;
  }
  for (const node of tree.value) walk(node);
  ownUse.value = ownOut;
  familyUse.value = famOut;
}

function usageLabel(id: number): string {
  const n = ownUse.value[id] ?? 0;
  const nested = familyUse.value[id] ?? n;
  return `${n} on tag · ${nested} with nested`;
}

watch(tree, () => void loadTagCounts());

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

const askStyle = computed(() => {
  const ask = jumpAsk.value;
  const dock = panelDockRef.value;
  if (!ask || !dock) return {};
  const w = 196;
  const h = 108;
  const boxW = dock.clientWidth;
  const boxH = dock.clientHeight;
  let left = ask.x + 8;
  if (left + w > boxW - 8) left = ask.x - w - 8;
  if (left < 8) left = 8;
  let top = ask.y;
  if (top + h > boxH - 8) top = Math.max(8, boxH - h - 8);
  if (top < 8) top = 8;
  return { left: `${left}px`, top: `${top}px` };
});

const openCat = computed(() => {
  const id = openId.value;
  if (id == null || movingId.value != null) return null;
  return categories.value.find((c) => c.id === id) ?? null;
});

function isExpanded(id: number): boolean {
  if (movingId.value === id) return false;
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
  await loadUsage(cat);
  await nextTick();
  syncChrome();
}

async function loadUsage(cat: Category) {
  const rows = await listActivitiesByCategory(cat.id);
  usages[cat.id] = rows;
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
    (usages[cat.id] ?? []).map((r) => r.colour ?? ""),
  );
});

function filteredUsage(id: number): ActivityObject[] {
  const rows = usages[id] ?? [];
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
  if (cat) void loadUsage(cat);
}

function rowStyle(id: number): Record<string, string> {
  const o = offsets[id];
  if (!o || (o.x === 0 && o.y === 0)) return {};
  return { transform: `translate(${o.x}px, ${o.y}px)` };
}

function measureRoot(): HTMLElement | null {
  return treeScrollRef.value;
}

function measureRows(): Map<number, DOMRect> {
  const out = new Map<number, DOMRect>();
  const root = measureRoot();
  if (!root) return out;
  for (const el of root.querySelectorAll<HTMLElement>("[data-cat-row]")) {
    const id = Number(el.dataset.catId);
    if (Number.isFinite(id)) out.set(id, el.getBoundingClientRect());
  }
  return out;
}

function layoutPoint(id: number, visual: DOMRect): { x: number; y: number } {
  const o = offsets[id] ?? { x: 0, y: 0 };
  return { x: visual.left - o.x, y: visual.top - o.y };
}

function captureMetrics() {
  const rows = measureRows();
  let d0: number | null = null;
  let d1: number | null = null;
  let h = 0;
  const root = measureRoot();
  for (const [id, r] of rows) {
    const p = layoutPoint(id, r);
    const depth = Number(
      root
        ?.querySelector(`[data-cat-row][data-cat-id="${id}"]`)
        ?.getAttribute("data-cat-depth") ?? 0,
    );
    if (depth === 0 && d0 == null) d0 = p.x;
    if (depth === 1 && d1 == null) d1 = p.x;
    if (!h) h = r.height;
  }
  indentPx = d1 != null && d0 != null ? Math.max(16, d1 - d0) : 28;
  rowH = h > 0 ? h : 32;
}

function applyOffsets() {
  for (const [id, s] of springs) {
    offsets[id] = { x: s.x.value, y: s.y.value };
  }
  syncChrome();
}

function flipFrom(prev: Map<number, DOMRect>) {
  const next = measureRows();
  const mid = movingId.value;
  for (const [id, lastVis] of next) {
    const last = layoutPoint(id, lastVis);
    const firstVis = prev.get(id);
    const first = firstVis ? layoutPoint(id, firstVis) : last;
    let pair = springs.get(id);
    if (!pair) {
      pair = {
        x: new SpringValue(0, SPRING_DIRECT),
        y: new SpringValue(0, SPRING_DIRECT),
      };
      springs.set(id, pair);
    }
    if (id === mid) {
      pair.x.jump(0);
      pair.y.jump(0);
      offsets[id] = { x: 0, y: 0 };
      continue;
    }
    const dx = first.x - last.x;
    const dy = first.y - last.y;
    pair.x.value += dx;
    pair.y.value += dy;
    pair.x.setTarget(0);
    pair.y.setTarget(0);
  }
  applyOffsets();
  stopSprings?.();
  if (prefersReducedMotion()) {
    for (const s of springs.values()) {
      s.x.jump(0);
      s.y.jump(0);
    }
    applyOffsets();
    return;
  }
  const list = [...springs.values()].flatMap((s) => [s.x, s.y]);
  stopSprings = runSpringFrameLoop(list, applyOffsets);
}

function setGhost(e: PointerEvent, p: Press) {
  const cat = categories.value.find((c) => c.id === p.id);
  ghost.value = {
    x: e.clientX - p.ox,
    y: e.clientY - p.oy,
    name: cat?.name ?? "",
    colour: cat?.colour ?? null,
  };
}

async function enterMove(p: Press, e: PointerEvent) {
  const prev = measureRows();
  expandSnap = { id: p.id, open: expanded.value[p.id] !== false };
  movingId.value = p.id;
  expanded.value = { ...expanded.value, [p.id]: false };
  previewSlot.value = currentSlot(categories.value, p.id);
  setGhost(e, p);
  await nextTick();
  if (movingId.value !== p.id) return;
  captureMetrics();
  flipFrom(prev);
  updatePreview(e);
}

function collectRowBoxes(): RowBox[] {
  const root = measureRoot();
  if (!root) return [];
  const out: RowBox[] = [];
  for (const el of root.querySelectorAll<HTMLElement>("[data-cat-row]")) {
    const id = Number(el.dataset.catId);
    const depth = Number(el.dataset.catDepth ?? 0);
    if (!Number.isFinite(id)) continue;
    const r = el.getBoundingClientRect();
    out.push({
      id,
      depth,
      left: r.left,
      top: r.top,
      right: r.right,
      bottom: r.bottom,
    });
  }
  return out;
}

function hitZone(e: PointerEvent): HitZone {
  if (!insideTree(e)) return "outside";
  const r = treeScrollRef.value?.getBoundingClientRect();
  if (!r) return "chrome";
  if (
    e.clientX >= r.left &&
    e.clientX <= r.right &&
    e.clientY >= r.top &&
    e.clientY <= r.bottom
  ) {
    return "tree";
  }
  return "chrome";
}

function updatePreview(e: PointerEvent) {
  const mid = movingId.value;
  if (mid == null || !press) return;
  setGhost(e, press);
  const zone = hitZone(e);
  const last = previewSlot.value ?? currentSlot(categories.value, mid);
  if (zone !== "tree") {
    syncChrome();
    return;
  }
  captureMetrics();
  const scroll = treeScrollRef.value?.getBoundingClientRect();
  if (!scroll) {
    syncChrome();
    return;
  }
  const slot = pickSlotFromPointer(
    {
      cats: categories.value,
      moverId: mid,
      x: e.clientX,
      y: e.clientY,
      rows: collectRowBoxes(),
      expanded: (id) => id !== mid && expanded.value[id] !== false,
      indentPx,
      rowH,
      tree: {
        left: scroll.left,
        top: scroll.top,
        right: scroll.right,
        bottom: scroll.bottom,
      },
      zone,
    },
    last,
  );
  if (previewSlot.value && slotEq(previewSlot.value, slot)) {
    syncChrome();
    return;
  }
  const prev = measureRows();
  previewSlot.value = slot;
  void nextTick(() => flipFrom(prev));
}

function insideTree(e: PointerEvent): boolean {
  const r = treeCardRef.value?.getBoundingClientRect();
  if (!r) return false;
  return (
    e.clientX >= r.left &&
    e.clientX <= r.right &&
    e.clientY >= r.top &&
    e.clientY <= r.bottom
  );
}

function pillRect(id: number): DOMRect | null {
  const scroll = treeScrollRef.value;
  const row = scroll?.querySelector<HTMLElement>(
    `[data-cat-row][data-cat-id="${id}"]`,
  );
  const pill = row?.querySelector<HTMLElement>(".tag-btn");
  return (pill ?? row)?.getBoundingClientRect() ?? null;
}

function finishSettle(
  mid: number,
  snap: { id: number; open: boolean } | null,
) {
  if (!settling) return;
  settling = false;
  stopGhostSpring?.();
  stopGhostSpring = null;
  ghost.value = null;
  const prev = measureRows();
  movingId.value = null;
  previewSlot.value = null;
  if (snap != null && snap.id === mid) {
    expanded.value = { ...expanded.value, [mid]: snap.open };
  }
  void nextTick(() => {
    flipFrom(prev);
    syncChrome();
  });
}

function endMove(commit: boolean) {
  if (settling) return;
  const mid = movingId.value;
  const slot = previewSlot.value;
  const snap = expandSnap;
  expandSnap = null;
  press = null;
  insertLine.value = null;
  if (mid == null) return;

  const persist =
    commit &&
    slot != null &&
    !slotEq(currentSlot(categories.value, mid), slot);

  if (!commit) {
    previewSlot.value = null;
  } else if (persist && slot?.parentId != null) {
    expanded.value = { ...expanded.value, [slot.parentId]: true };
  }
  if (persist && slot) {
    void move(mid, slot.parentId, slot.beforeId);
  }

  settling = true;
  const start = ghost.value;
  void (async () => {
    const prev = measureRows();
    await nextTick();
    flipFrom(prev);
    await nextTick();
    const dest = pillRect(mid);
    if (!start || !dest || prefersReducedMotion()) {
      finishSettle(mid, snap);
      return;
    }
    const sx = new SpringValue(start.x, SPRING_DIRECT);
    const sy = new SpringValue(start.y, SPRING_DIRECT);
    sx.setTarget(dest.left);
    sy.setTarget(dest.top);
    stopGhostSpring?.();
    stopGhostSpring = runSpringFrameLoop([sx, sy], () => {
      if (ghost.value) {
        ghost.value = { ...ghost.value, x: sx.value, y: sy.value };
      }
      if (sx.atRest && sy.atRest) finishSettle(mid, snap);
    });
  })();
}

function onTagPointerDown(cat: Category, e: PointerEvent) {
  if (settling || movingId.value != null) return;
  if (e.button !== 0) return;
  const grip = e.currentTarget as HTMLElement;
  const row = grip.closest("[data-cat-row]");
  const pill = row?.querySelector<HTMLElement>(".tag-btn");
  const r = (pill ?? grip).getBoundingClientRect();
  press = {
    id: cat.id,
    x: e.clientX,
    y: e.clientY,
    ox: e.clientX - r.left,
    oy: e.clientY - r.top,
  };
}

function onWinMove(e: PointerEvent) {
  if (!press) return;
  if (movingId.value == null) {
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    if (Math.hypot(dx, dy) < CATEGORY_DRAG_THRESHOLD_PX) return;
    void enterMove(press, e);
    return;
  }
  updatePreview(e);
}

function onWinUp(e: PointerEvent) {
  if (settling) return;
  if (movingId.value != null) {
    endMove(insideTree(e));
    return;
  }
  press = null;
}

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape" || movingId.value == null) return;
  e.preventDefault();
  if (settling) return;
  endMove(false);
}

function syncInsertLine() {
  const mid = movingId.value;
  const slot = previewSlot.value;
  const scroll = treeScrollRef.value;
  if (mid == null || slot == null || !scroll) {
    insertLine.value = null;
    return;
  }
  const row = scroll.querySelector<HTMLElement>(
    `[data-cat-row][data-cat-id="${mid}"]`,
  );
  const box = scroll.getBoundingClientRect();
  if (!row) {
    insertLine.value = null;
    return;
  }
  const r = row.getBoundingClientRect();
  const depth = slotDepth(categories.value, slot);
  const left = 10 + 20 + depth * indentPx;
  insertLine.value = {
    top: r.top + r.height / 2 - box.top + scroll.scrollTop,
    left,
    width: Math.max(24, box.width - left - 12),
  };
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

const USAGE_LIST_RESERVE_PX = 8 + 7 * 1.7 * 16;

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
  panelTop.value = Math.min(maxTop, Math.max(minTop, next));
}

function syncChrome() {
  syncPanelFollow();
  syncInsertLine();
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

function confirmDelete() {
  const id = pendingDelete.value;
  pendingDelete.value = null;
  if (id == null) return;
  if (openId.value === id) openId.value = null;
  void remove(id);
}
</script>

<template>
  <section class="page">
    <div
      ref="treeCardRef"
      class="tree-card"
      :class="{ dnd: movingId != null }"
    >
      <header class="tree-head">Tags</header>
      <p v-if="error" class="err">{{ error }}</p>
      <div ref="cardBodyRef" class="card-body">
        <div ref="treeScrollRef" class="tree-scroll" @scroll="onTreeScroll">
          <p v-if="displayTree.length === 0" class="empty">No tags yet.</p>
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
            @ask-delete="pendingDelete = $event"
            @toggle-colour-pick="
              colourPickFor = colourPickFor === $event ? null : $event
            "
          />
          <div
            v-if="jumpAsk"
            ref="jumpAskEl"
            class="jump-ask"
            :style="askStyle"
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
          + Add tags
        </button>
      </footer>
    </div>

    <Teleport to="body">
      <div
        v-if="ghost"
        class="cat-ghost"
        :style="{ left: `${ghost.x}px`, top: `${ghost.y}px` }"
      >
        <CategoryTag :name="ghost.name" :colour="ghost.colour" />
      </div>
    </Teleport>

    <div v-if="pendingDelete != null" class="overlay" role="dialog">
      <div class="dialog">
        <h3>Delete this tag?</h3>
        <p>Deletes descendants. Those activities lose this tag.</p>
        <div class="dialog-actions">
          <button type="button" class="btn" @click="pendingDelete = null">
            Cancel
          </button>
          <button type="button" class="btn danger" @click="confirmDelete">
            Delete
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.page {
  position: relative;
}
.tree-card {
  display: flex;
  flex-direction: column;
  width: 50%;
  max-height: min(36rem, calc(100vh - 12rem));
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-text) 10%, transparent);
}
.card-body {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
}
.tree-card.dnd {
  user-select: none;
  cursor: grabbing;
}
.tree-head {
  flex: 0 0 auto;
  padding: 10px 12px 8px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-text);
}
.tree-scroll {
  position: relative;
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  min-height: 8rem;
  overflow: auto;
  padding: 4px 10px 8px;
  scrollbar-width: thin;
  scrollbar-color: var(--color-text-muted) transparent;
}
.tree-scroll::-webkit-scrollbar {
  width: 4px;
}
.tree-scroll::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}
.tree-scroll::-webkit-scrollbar-thumb {
  background: var(--color-text-muted);
  border-radius: 999px;
}
.tree-scroll::-webkit-scrollbar-track {
  background: transparent;
}
.tree-foot {
  flex: 0 0 auto;
  padding: 8px 10px 10px;
  border-top: 1px solid var(--color-border);
}
.tree {
  list-style: none;
  margin: 0;
  padding: 0 0 0 20px;
}
.insert-line {
  position: absolute;
  height: 2px;
  background: var(--color-accent);
  pointer-events: none;
  z-index: 4;
}
.insert-line::before,
.insert-line::after {
  content: "";
  position: absolute;
  top: 50%;
  width: 7px;
  height: 7px;
  margin-top: -3.5px;
  border-radius: 999px;
  background: var(--color-accent);
}
.insert-line::before {
  left: -3px;
}
.insert-line::after {
  right: -3px;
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
.panel-layer {
  position: absolute;
  top: 2px;
  right: 8px;
  width: min(280px, calc(100% - 16px));
  z-index: 3;
  pointer-events: none;
}
.panel-dock {
  position: relative;
  z-index: 1;
  width: 100%;
  min-width: 0;
  pointer-events: auto;
}
.jump-ask {
  position: absolute;
  z-index: 6;
  width: 196px;
  padding: 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  corner-shape: squircle;
  background: var(--color-surface);
  box-shadow: 0 1px 4px rgba(26, 29, 36, 0.12);
}
.jump-ask-title {
  margin: 0 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--color-text);
}
.jump-ask-skip {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 10px;
  font-size: 12px;
  color: var(--color-text-muted);
}
.jump-ask-actions {
  display: flex;
  justify-content: flex-end;
  gap: 6px;
}
.jump-ask-btn {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  corner-shape: squircle;
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-size: 12px;
  padding: 3px 10px;
  cursor: pointer;
}
.jump-ask-btn.ok {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: #fff;
}
.empty,
.err {
  font-size: 13px;
  margin: 0 0 8px;
}
.err {
  color: #c53030;
  padding: 0 12px;
}
.btn {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: 6px;
  padding: 6px 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.btn.primary {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: #fff;
}
.btn.danger {
  color: #c53030;
}
.overlay {
  position: fixed;
  inset: 0;
  background: color-mix(in srgb, var(--color-text) 28%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
  z-index: 30;
}
.dialog {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
  max-width: 22rem;
}
.dialog h3 {
  margin: 0 0 var(--space-2);
  font-size: 15px;
}
.dialog p {
  margin: 0 0 var(--space-3);
  font-size: 13px;
  color: var(--color-text-muted);
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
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
