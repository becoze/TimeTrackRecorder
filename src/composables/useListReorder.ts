// One drag-to-reorder for the Library's lists (V3.4 T55; moved out of the Tags view, ONE-1): a
// press on a grip becomes a drag after 6px; the dragged row is shown in its new place (hidden, the
// host renders the preview from `previewSlot`), the other rows spring there from where they were
// (FLIP), a ghost follows the pointer, an insert line marks the row's new place (Q8: one line for
// every list); a drop inside the list's card saves, Esc or a drop outside springs it back. Each list passes where a row sits and where it would drop (the tag tree with
// parents, flat lists without), and how a move is saved.
import { computed, nextTick, reactive, ref, watch, type Ref } from "vue";
import {
  flatSlotAt,
  flatSlotEq,
  flatSlotOf,
  moveInOrder,
  nudgeOrder,
  type FlatSlot,
} from "../lib/layout/listOrder";
import {
  prefersReducedMotion,
  runSpringFrameLoop,
  SPRING_DIRECT,
  SpringValue,
} from "../lib/timeline/spring";

/** Pointer travel before a press becomes a drag. */
const REORDER_THRESHOLD_PX = 6;

/** Inside the list's scroll box, on the card's chrome around it, or off the card. */
export type ReorderZone = "tree" | "chrome" | "outside";

export type ReorderOptions<S> = {
  /** The scroll box the rows are measured in. */
  root: Ref<HTMLElement | null>;
  /** The list's card: a drop off it cancels. */
  area: Ref<HTMLElement | null>;
  /** Selects the row elements inside `root`; `rowId` reads a row's id. */
  rowSelector: string;
  rowId: (el: HTMLElement) => number;
  /** Where the row sits now. */
  current: (id: number) => S;
  /** Where the pointer would drop it (`last` is the slot shown now). */
  slotAt: (e: PointerEvent, id: number, last: S, zone: "tree") => S;
  eq: (a: S, b: S) => boolean;
  /** Save the move (only called when the slot differs from `current`). */
  commit: (id: number, slot: S) => void;
  /** Read layout metrics the slot maths needs, before a slot is picked. */
  measure?: () => void;
  /** Keep the dragged copy below a labelled guide while it crosses the target row. */
  guideGap?: number;
  /** Where the ghost lands after a drop. */
  landing?: (id: number) => DOMRect | null;
  onStart?: (id: number) => void;
  onEnd?: (id: number) => void;
  /** Redraw what else follows the rows (side panel, connector). */
  onFrame?: () => void;
};

type Press = { id: number; x: number; y: number; ox: number; oy: number };

/** Where a dragged row will go, in the scroll box's content (px). */
export type InsertLine = { top: number; left: number; width: number };

export function useListReorder<S>(opts: ReorderOptions<S>) {
  const movingId = ref<number | null>(null);
  const previewSlot = ref(null) as Ref<S | null>;
  const ghost = ref<{ id: number; x: number; y: number } | null>(null);
  const insertLine = ref<InsertLine | null>(null);
  // Marks the card while a row is dragged, until it lands: the list goes inert (Q9; the shared
  // row's and library.css's `[data-reordering]` rules).
  watch(movingId, (id) => opts.area.value?.toggleAttribute("data-reordering", id != null));
  const offsets = reactive<Record<number, { x: number; y: number }>>({});
  const springs = new Map<number, { x: SpringValue; y: SpringValue }>();
  let press: Press | null = null;
  let stopSprings: (() => void) | null = null;
  let stopGhostSpring: (() => void) | null = null;
  let settling = false;

  function rowStyle(id: number): Record<string, string> {
    const o = offsets[id];
    if (!o || (o.x === 0 && o.y === 0)) return {};
    return { transform: `translate(${o.x}px, ${o.y}px)` };
  }

  /** The line across the middle of the dragged row's new place (its own indent in the tree). */
  function syncLine() {
    const mid = movingId.value;
    const root = opts.root.value;
    const row = mid == null || previewSlot.value == null ? undefined : rowElOf(mid);
    if (!root || !row) {
      insertLine.value = null;
      return;
    }
    const box = root.getBoundingClientRect();
    const r = row.getBoundingClientRect();
    const y = r.top + r.height / 2;
    insertLine.value = { top: y - box.top + root.scrollTop, left: r.left - box.left, width: r.width };
    if (opts.guideGap && press && ghost.value && ghost.value.y >= y - r.height) {
      ghost.value.y = Math.max(ghost.value.y, y + opts.guideGap);
    }
  }

  function frame() {
    syncLine();
    opts.onFrame?.();
  }

  function rowElOf(id: number): HTMLElement | undefined {
    const els = opts.root.value?.querySelectorAll<HTMLElement>(opts.rowSelector) ?? [];
    return [...els].find((el) => opts.rowId(el) === id);
  }

  function measureRows(): Map<number, DOMRect> {
    const out = new Map<number, DOMRect>();
    const root = opts.root.value;
    if (!root) return out;
    for (const el of root.querySelectorAll<HTMLElement>(opts.rowSelector)) {
      const id = opts.rowId(el);
      if (Number.isFinite(id)) out.set(id, el.getBoundingClientRect());
    }
    return out;
  }

  /** A row's place without its current offset. */
  function layoutPoint(id: number, visual: DOMRect): { x: number; y: number } {
    const o = offsets[id] ?? { x: 0, y: 0 };
    return { x: visual.left - o.x, y: visual.top - o.y };
  }

  /** Every row's place without its offset, and its height (for the host's own metrics). */
  function layoutRows(): Map<number, { x: number; y: number; height: number }> {
    const out = new Map<number, { x: number; y: number; height: number }>();
    for (const [id, r] of measureRows()) out.set(id, { ...layoutPoint(id, r), height: r.height });
    return out;
  }

  function applyOffsets() {
    for (const [id, s] of springs) offsets[id] = { x: s.x.value, y: s.y.value };
    frame();
  }

  function pairOf(id: number) {
    let pair = springs.get(id);
    if (!pair) {
      pair = { x: new SpringValue(0, SPRING_DIRECT), y: new SpringValue(0, SPRING_DIRECT) };
      springs.set(id, pair);
    }
    return pair;
  }

  /** Every row springs from where it was (`prev`) to where it is now; the moving row jumps. */
  function flipFrom(prev: Map<number, DOMRect>) {
    for (const [id, lastVis] of measureRows()) {
      const last = layoutPoint(id, lastVis);
      const firstVis = prev.get(id);
      const first = firstVis ? layoutPoint(id, firstVis) : last;
      const pair = pairOf(id);
      if (id === movingId.value) {
        pair.x.jump(0);
        pair.y.jump(0);
        offsets[id] = { x: 0, y: 0 };
        continue;
      }
      pair.x.value += first.x - last.x;
      pair.y.value += first.y - last.y;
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
    stopSprings = runSpringFrameLoop([...springs.values()].flatMap((s) => [s.x, s.y]), applyOffsets);
  }

  /** A change to the list's order outside a drag (an arrow key): the rows spring to their places. */
  async function animate(change: () => void | Promise<void>) {
    const prev = measureRows();
    await change();
    await nextTick();
    flipFrom(prev);
  }

  function setGhost(e: PointerEvent, p: Press) {
    ghost.value = { id: p.id, x: e.clientX - p.ox, y: e.clientY - p.oy };
  }

  function inside(el: HTMLElement | null, e: PointerEvent): boolean {
    const r = el?.getBoundingClientRect();
    if (!r) return false;
    return e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }

  function zoneOf(e: PointerEvent): ReorderZone {
    if (!inside(opts.area.value, e)) return "outside";
    return inside(opts.root.value, e) ? "tree" : "chrome";
  }

  function updatePreview(e: PointerEvent) {
    const mid = movingId.value;
    if (mid == null || !press) return;
    setGhost(e, press);
    if (zoneOf(e) !== "tree") {
      frame();
      return;
    }
    opts.measure?.();
    const last = previewSlot.value ?? opts.current(mid);
    const slot = opts.slotAt(e, mid, last, "tree");
    if (previewSlot.value && opts.eq(previewSlot.value, slot)) {
      frame();
      return;
    }
    const prev = measureRows();
    previewSlot.value = slot;
    void nextTick(() => flipFrom(prev));
  }

  async function enterMove(p: Press, e: PointerEvent) {
    const prev = measureRows();
    movingId.value = p.id;
    opts.onStart?.(p.id);
    previewSlot.value = opts.current(p.id);
    setGhost(e, p);
    await nextTick();
    if (movingId.value !== p.id) return;
    opts.measure?.();
    flipFrom(prev);
    updatePreview(e);
  }

  function finishSettle(mid: number) {
    if (!settling) return;
    settling = false;
    stopGhostSpring?.();
    stopGhostSpring = null;
    ghost.value = null;
    const prev = measureRows();
    movingId.value = null;
    previewSlot.value = null;
    opts.onEnd?.(mid);
    void nextTick(() => {
      flipFrom(prev);
      frame();
    });
  }

  /** The ghost springs onto the row's place, then the drag ends. */
  async function settle(mid: number, start: { x: number; y: number } | null) {
    const prev = measureRows();
    await nextTick();
    flipFrom(prev);
    await nextTick();
    const dest = opts.landing?.(mid) ?? null;
    if (!start || !dest || prefersReducedMotion()) {
      finishSettle(mid);
      return;
    }
    const sx = new SpringValue(start.x, SPRING_DIRECT);
    const sy = new SpringValue(start.y, SPRING_DIRECT);
    sx.setTarget(dest.left);
    sy.setTarget(dest.top);
    stopGhostSpring?.();
    stopGhostSpring = runSpringFrameLoop([sx, sy], () => {
      if (ghost.value) ghost.value = { ...ghost.value, x: sx.value, y: sy.value };
      if (sx.atRest && sy.atRest) finishSettle(mid);
    });
  }

  /** Callers check first: a drag is on (`mid`) and not settling. */
  function endMove(mid: number, save: boolean) {
    const slot = previewSlot.value;
    press = null;
    if (!save) previewSlot.value = null;
    else if (slot != null && !opts.eq(opts.current(mid), slot)) opts.commit(mid, slot);
    settling = true;
    void settle(mid, ghost.value);
  }

  /** Start the copy at the row, or at a preview position clear of the drop guide. */
  function pressOn(id: number, e: PointerEvent, anchor: HTMLElement | Pick<DOMRect, "left" | "top">) {
    if (settling || movingId.value != null || e.button !== 0) return;
    const r = "getBoundingClientRect" in anchor ? anchor.getBoundingClientRect() : anchor;
    press = { id, x: e.clientX, y: e.clientY, ox: e.clientX - r.left, oy: e.clientY - r.top };
  }

  function onMove(e: PointerEvent) {
    if (!press) return;
    if (movingId.value == null) {
      if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < REORDER_THRESHOLD_PX) return;
      void enterMove(press, e);
      return;
    }
    updatePreview(e);
  }

  function onUp(e: PointerEvent) {
    if (settling) return;
    const mid = movingId.value;
    if (mid != null) {
      endMove(mid, inside(opts.area.value, e));
      return;
    }
    press = null;
  }

  function onKey(e: KeyboardEvent) {
    const mid = movingId.value;
    if (e.key !== "Escape" || mid == null) return;
    e.preventDefault();
    if (settling) return;
    endMove(mid, false);
  }

  function listen(on: boolean) {
    const m = on ? "addEventListener" : "removeEventListener";
    window[m]("pointermove", onMove as EventListener);
    window[m]("pointerup", onUp as EventListener);
    window[m]("pointercancel", onUp as EventListener);
    window[m]("keydown", onKey as EventListener);
  }

  function stop() {
    listen(false);
    stopSprings?.();
    stopGhostSpring?.();
  }

  return { movingId, previewSlot, ghost, insertLine, rowStyle, layoutRows, press: pressOn, animate, listen, stop };
}

/**
 * A flat list on the shared drag (V3.4 T55; the Library's Templates and Groups): rows carry
 * `data-row-id`; the order shown follows the preview; ↑ / ↓ on a grip moves it one place. `save` writes a whole new order.
 */
export function useFlatListReorder<T extends { id: number }>(opts: {
  root: Ref<HTMLElement | null>;
  area: Ref<HTMLElement | null>;
  items: Ref<T[]>;
  save: (ids: number[]) => Promise<void>;
  /** Redraw what else follows the rows (a side panel). */
  onFrame?: () => void;
}) {
  const SELECTOR = "[data-row-id]";
  const ids = computed(() => opts.items.value.map((row) => row.id));
  const byId = computed(() => new Map(opts.items.value.map((row) => [row.id, row])));

  const rowEl = (id: number) => opts.root.value?.querySelector<HTMLElement>(`[data-row-id="${id}"]`) ?? null;

  function bands() {
    const els = opts.root.value?.querySelectorAll<HTMLElement>(SELECTOR) ?? [];
    return [...els].map((el) => {
      const r = el.getBoundingClientRect();
      return { id: Number(el.dataset.rowId), top: r.top, bottom: r.bottom };
    });
  }

  const reorder = useListReorder<FlatSlot>({
    root: opts.root,
    area: opts.area,
    rowSelector: SELECTOR,
    rowId: (el) => Number(el.dataset.rowId),
    current: (id) => flatSlotOf(ids.value, id),
    slotAt: (e, id) => flatSlotAt(bands(), id, e.clientY),
    eq: flatSlotEq,
    commit: (id, slot) => void opts.save(moveInOrder(ids.value, id, slot.beforeId)),
    landing: (id) => rowEl(id)?.getBoundingClientRect() ?? null,
    onFrame: () => opts.onFrame?.(),
  });

  /** Only a drag needs a preview. Otherwise the store already has the right order. */
  const shown = computed(() => {
    const mid = reorder.movingId.value;
    const slot = reorder.previewSlot.value;
    if (mid == null || slot == null) return opts.items.value;
    return moveInOrder(ids.value, mid, slot.beforeId).flatMap((id) => byId.value.get(id) ?? []);
  });
  const ghostItem = computed(() => {
    const ghost = reorder.ghost.value;
    return ghost ? byId.value.get(ghost.id) ?? null : null;
  });

  function pressRow(id: number, e: PointerEvent) {
    const row = rowEl(id);
    if (!row) return;
    reorder.press(id, e, row);
  }

  /** ↑ / ↓ on a grip: one place, the rows springing; focus stays on the grip. */
  async function nudge(id: number, dir: 1 | -1) {
    const next = nudgeOrder(ids.value, id, dir);
    if (!next || reorder.movingId.value != null) return;
    await reorder.animate(() => opts.save(next));
    rowEl(id)?.querySelector<HTMLElement>("[data-row-grip]")?.focus();
  }

  return { ...reorder, shown, ghostItem, pressRow, nudge };
}
