// One drag-to-reorder (V3.4 T55): a press that becomes a drag, the preview slot, the rows springing
// to their new places, a drop that saves, Esc or a drop off the card that doesn't, the arrow-key
// animation; driven through the window listeners with stand-in rows.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { nextTick, ref } from "vue";

type Rect = { left: number; top: number; right: number; bottom: number; width: number; height: number };
const rect = (left: number, top: number, width = 200, height = 32): Rect => ({
  left, top, right: left + width, bottom: top + height, width, height,
});

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
let handlers: Record<string, (e: unknown) => void>;
let removed: string[];

/** Rows at these tops (id → top); change `tops` to move them, as a re-render would. */
const tops: Record<number, number> = {};
const rowEl = (id: number) => ({ dataset: { id: String(id) }, getBoundingClientRect: () => rect(0, tops[id]) });

async function make(reduceMotion: boolean, guideGap?: number) {
  vi.resetModules();
  const spring = await import("../../src/lib/timeline/spring");
  spring.setSettingsReduceMotion(reduceMotion);
  const { useListReorder } = await import("../../src/composables/useListReorder");
  Object.assign(tops, { 1: 0, 2: 32, 3: 64 });
  const root = ref<HTMLElement | null>({
    scrollTop: 0,
    querySelectorAll: () => [1, 2, 3].map(rowEl),
    getBoundingClientRect: () => rect(0, 0, 300, 200),
  } as unknown as HTMLElement);
  const marked = vi.fn();
  const area = ref<HTMLElement | null>({
    getBoundingClientRect: () => rect(0, -40, 300, 300),
    toggleAttribute: marked,
  } as unknown as HTMLElement);
  const calls = { commit: vi.fn(), onStart: vi.fn(), onEnd: vi.fn(), onFrame: vi.fn(), measure: vi.fn() };
  let next: { before: number | null } = { before: 2 };
  const slotAt = vi.fn(() => next);
  const r = useListReorder<{ before: number | null }>({
    root,
    area,
    guideGap,
    rowSelector: "[data-row]",
    rowId: (el) => Number(el.dataset.id),
    current: (id) => ({ before: id === 3 ? null : id + 1 }),
    slotAt,
    eq: (a, b) => a.before === b.before,
    landing: (id) => rect(10, tops[id]) as unknown as DOMRect,
    ...calls,
  });
  r.listen(true);
  return { r, root, area, marked, calls, slotAt, setNext: (s: { before: number | null }) => (next = s) };
}

const pointer = (x: number, y: number, button = 0) => ({ clientX: x, clientY: y, button }) as unknown as PointerEvent;
const anchor = { getBoundingClientRect: () => rect(20, 64) } as unknown as HTMLElement;
async function settleAll() {
  for (let i = 0; i < 6; i++) await nextTick();
  for (let i = 0; i < 2000 && frames.size > 0; i++) {
    const due = frames;
    frames = new Map();
    for (const cb of due.values()) cb(performance.now() + i * 16);
    await nextTick();
  }
}

beforeEach(() => {
  frames = new Map();
  handlers = {};
  removed = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("window", {
    addEventListener: (t: string, fn: (e: unknown) => void) => (handlers[t] = fn),
    removeEventListener: (t: string) => removed.push(t),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("listening", () => {
  test("pointer and Esc listeners on the window, off again on stop", async () => {
    const { r } = await make(true);
    expect(Object.keys(handlers).sort()).toEqual(["keydown", "pointercancel", "pointermove", "pointerup"]);
    r.stop();
    expect(removed.sort()).toEqual(["keydown", "pointercancel", "pointermove", "pointerup"]);
  });
});

describe("a press", () => {
  test("stays a press under 6px, and becomes a drag past it", async () => {
    const { r, calls } = await make(true);
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(33, 72));
    expect(r.movingId.value).toBeNull();
    handlers.pointermove(pointer(30, 60));
    expect(r.movingId.value).toBe(3);
    expect(calls.onStart).toHaveBeenCalledWith(3);
    expect(r.ghost.value).toEqual({ id: 3, x: 20, y: 54 });
    expect(r.previewSlot.value).toEqual({ before: null });
  });

  test("a copy anchored beside the grip clears the guide and follows the pointer away", async () => {
    const { r } = await make(true, 16);
    r.press(3, pointer(180, 70), { left: 120, top: 94 });
    handlers.pointermove(pointer(196, 48));
    await settleAll();
    expect(r.ghost.value).toEqual({ id: 3, x: 136, y: 96 });
    handlers.pointermove(pointer(180, 110));
    expect(r.ghost.value).toEqual({ id: 3, x: 120, y: 134 });
    handlers.pointermove(pointer(180, -60));
    expect(r.ghost.value).toEqual({ id: 3, x: 120, y: -36 });
  });

  test("a right-button press, or a release before moving, starts nothing", async () => {
    const { r } = await make(true);
    r.press(3, pointer(30, 70, 2), anchor);
    handlers.pointermove(pointer(30, 20));
    expect(r.movingId.value).toBeNull();
    r.press(3, pointer(30, 70), anchor);
    handlers.pointerup(pointer(30, 70));
    handlers.pointermove(pointer(30, 20));
    expect(r.movingId.value).toBeNull();
  });
});

describe("the list while a row is dragged", () => {
  test("the card is marked from the drag's start until the row has landed (Q9)", async () => {
    const { r, marked } = await make(false);
    r.press(3, pointer(30, 70), anchor);
    await nextTick();
    expect(marked).not.toHaveBeenCalled();
    handlers.pointermove(pointer(30, 20));
    await nextTick();
    expect(marked).toHaveBeenLastCalledWith("data-reordering", true);
    handlers.pointerup(pointer(30, 20));
    for (let i = 0; i < 4; i++) await nextTick();
    expect(marked).toHaveBeenCalledTimes(1);
    await settleAll();
    expect(marked).toHaveBeenLastCalledWith("data-reordering", false);
  });
});

describe("the preview", () => {
  test("asks for a slot inside the list, after the host's measure, and shows it", async () => {
    const { r, calls, slotAt } = await make(true);
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await settleAll();
    expect(calls.measure).toHaveBeenCalled();
    expect(slotAt).toHaveBeenLastCalledWith(expect.anything(), 3, { before: null }, "tree");
    expect(r.previewSlot.value).toEqual({ before: 2 });
  });

  test("an insert line crosses the middle of the dragged row's place, for every list (Q8)", async () => {
    const { r } = await make(true);
    expect(r.insertLine.value).toBeNull();
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await settleAll();
    expect(r.insertLine.value).toEqual({ top: 80, left: 0, width: 200 });
    handlers.keydown({ key: "Escape", preventDefault: vi.fn() });
    await settleAll();
    expect(r.insertLine.value).toBeNull();
  });

  test("on the card's chrome the slot holds and the host just redraws", async () => {
    const { r, calls, slotAt } = await make(true);
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await settleAll();
    slotAt.mockClear();
    calls.onFrame.mockClear();
    handlers.pointermove(pointer(30, -20));
    expect(slotAt).not.toHaveBeenCalled();
    expect(calls.onFrame).toHaveBeenCalled();
  });

  test("off the card the slot holds, and a drop there saves nothing", async () => {
    const { r, calls, slotAt } = await make(true);
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await settleAll();
    slotAt.mockClear();
    handlers.pointermove(pointer(900, 20));
    expect(slotAt).not.toHaveBeenCalled();
    expect(r.previewSlot.value).toEqual({ before: 2 });
    handlers.pointerup(pointer(900, 20));
    expect(calls.commit).not.toHaveBeenCalled();
  });

  test("rows spring from where they were to where they are", async () => {
    const { r, setNext } = await make(false);
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await nextTick();
    await nextTick();
    setNext({ before: 1 });
    handlers.pointermove(pointer(30, 5));
    Object.assign(tops, { 1: 32, 2: 64 });
    await nextTick();
    expect(r.rowStyle(1)).toEqual({ transform: "translate(0px, -32px)" });
    await settleAll();
    expect(r.rowStyle(1)).toEqual({});
  });
});

describe("the drop", () => {
  test("inside the card, a new slot is saved, then the drag ends", async () => {
    const { r, calls } = await make(true);
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await settleAll();
    handlers.pointerup(pointer(30, 20));
    expect(calls.commit).toHaveBeenCalledWith(3, { before: 2 });
    await settleAll();
    expect([r.movingId.value, r.previewSlot.value, r.ghost.value]).toEqual([null, null, null]);
    expect(calls.onEnd).toHaveBeenCalledWith(3);
  });

  test("the slot it started in saves nothing", async () => {
    const { r, calls, setNext } = await make(true);
    setNext({ before: null });
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await settleAll();
    handlers.pointerup(pointer(30, 20));
    expect(calls.commit).not.toHaveBeenCalled();
  });

  test("off the card, or on Esc, nothing is saved", async () => {
    const { r, calls } = await make(true);
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await settleAll();
    handlers.pointerup(pointer(900, 20));
    expect(calls.commit).not.toHaveBeenCalled();
    await settleAll();
    r.press(2, pointer(30, 40), anchor);
    handlers.pointermove(pointer(30, 5));
    await settleAll();
    const esc = { key: "Escape", preventDefault: vi.fn() };
    handlers.keydown(esc);
    expect(esc.preventDefault).toHaveBeenCalled();
    expect(r.previewSlot.value).toBeNull();
    expect(calls.commit).not.toHaveBeenCalled();
  });

  test("with motion, the ghost springs onto the row's place before the drag ends", async () => {
    const { r } = await make(false);
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await nextTick();
    await nextTick();
    handlers.pointerup(pointer(30, 20));
    for (let i = 0; i < 4; i++) await nextTick();
    expect(r.movingId.value).toBe(3);
    await settleAll();
    expect(r.movingId.value).toBeNull();
    expect(r.ghost.value).toBeNull();
  });
});

describe("while a dropped row settles", () => {
  test("Esc with no drag is left alone; a second drop, Esc or press waits for the settle", async () => {
    const { r, calls } = await make(false);
    const idle = { key: "Escape", preventDefault: vi.fn() };
    handlers.keydown(idle);
    expect(idle.preventDefault).not.toHaveBeenCalled();
    r.press(3, pointer(30, 70), anchor);
    handlers.pointermove(pointer(30, 20));
    await nextTick();
    await nextTick();
    handlers.pointerup(pointer(30, 20));
    handlers.pointerup(pointer(30, 20));
    const esc = { key: "Escape", preventDefault: vi.fn() };
    handlers.keydown(esc);
    expect(esc.preventDefault).toHaveBeenCalled();
    r.press(1, pointer(30, 10), anchor);
    handlers.pointermove(pointer(30, 90));
    expect(calls.commit).toHaveBeenCalledTimes(1);
    expect(r.movingId.value).toBe(3);
    await settleAll();
    expect(r.movingId.value).toBeNull();
  });
});

describe("rest places", () => {
  test("each row's place and height, for the host's own metrics", async () => {
    const { r } = await make(true);
    expect([...r.layoutRows()]).toEqual([
      [1, { x: 0, y: 0, height: 32 }],
      [2, { x: 0, y: 32, height: 32 }],
      [3, { x: 0, y: 64, height: 32 }],
    ]);
  });
});

describe("missing parts", () => {
  test("no scroll box: no rows, no line; a row without an id is skipped; no card: a drop cancels", async () => {
    const { r, root, area, calls } = await make(true);
    const bad = { dataset: { id: "x" }, getBoundingClientRect: () => rect(0, 0) };
    root.value = { ...root.value, querySelectorAll: () => [bad, rowEl(1)] } as unknown as HTMLElement;
    expect([...r.layoutRows().keys()]).toEqual([1]);
    root.value = null;
    expect(r.layoutRows().size).toBe(0);
    area.value = null;
    r.press(1, pointer(30, 10), anchor);
    handlers.pointermove(pointer(30, 60));
    await settleAll();
    expect(r.insertLine.value).toBeNull();
    handlers.pointerup(pointer(30, 60));
    expect(calls.commit).not.toHaveBeenCalled();
  });
});

describe("arrow keys", () => {
  test("a change outside a drag still springs the rows", async () => {
    const { r } = await make(false);
    const change = vi.fn(() => {
      Object.assign(tops, { 1: 32, 2: 0 });
    });
    await r.animate(change);
    expect(change).toHaveBeenCalled();
    expect(r.rowStyle(1)).toEqual({ transform: "translate(0px, -32px)" });
    expect(r.rowStyle(2)).toEqual({ transform: "translate(0px, 32px)" });
  });
});

describe("a flat list (Templates, Groups)", () => {
  async function flat() {
    vi.resetModules();
    const spring = await import("../../src/lib/timeline/spring");
    spring.setSettingsReduceMotion(true);
    const { useFlatListReorder } = await import("../../src/composables/useListReorder");
    Object.assign(tops, { 1: 0, 2: 32, 3: 64 });
    const items = ref([1, 2, 3].map((id) => ({ id, name: "Row " + id })));
    const focus = vi.fn();
    const row = (id: number) => ({
      dataset: { rowId: String(id) },
      getBoundingClientRect: () => rect(8, tops[id]),
      querySelector: () => ({ focus }),
    });
    const root = ref({
      scrollTop: 0,
      querySelectorAll: () => items.value.map((item) => row(item.id)),
      querySelector: (sel: string) => {
        const id = Number(/"(\d+)"/.exec(sel)?.[1]);
        return items.value.some((item) => item.id === id) ? row(id) : null;
      },
      getBoundingClientRect: () => rect(0, 0, 300, 200),
    } as unknown as HTMLElement);
    const area = ref({
      getBoundingClientRect: () => rect(0, -40, 300, 300),
      toggleAttribute: vi.fn(),
    } as unknown as HTMLElement);
    const save = vi.fn(async (next: number[]) => {
      items.value = next.map((id) => items.value.find((item) => item.id === id)!);
    });
    const onFrame = vi.fn();
    const f = useFlatListReorder({ root, area, items, save, onFrame });
    f.listen(true);
    return { f, items, save, focus, onFrame };
  }

  test("a drag shows the previewed order and an insert line, then saves the new order", async () => {
    const { f, items, save, onFrame } = await flat();
    expect(f.shown.value).toBe(items.value);
    f.pressRow(3, pointer(30, 70));
    handlers.pointermove(pointer(30, 10));
    await settleAll();
    expect(f.shown.value.map((item) => item.id)).toEqual([3, 1, 2]);
    expect(f.ghostItem.value).toBe(items.value[2]);
    expect(f.insertLine.value).toEqual({ top: 80, left: 8, width: 200 });
    expect(onFrame).toHaveBeenCalled();
    handlers.pointerup(pointer(30, 10));
    expect(save).toHaveBeenCalledWith([3, 1, 2]);
    await settleAll();
    expect(f.insertLine.value).toBeNull();
    expect(f.shown.value).toBe(items.value);
    expect(f.ghostItem.value).toBeNull();
  });

  test("the dragged item follows a refreshed list and Escape restores that list without saving", async () => {
    const { f, items, save } = await flat();
    f.pressRow(3, pointer(30, 70));
    handlers.pointermove(pointer(30, 10));
    await settleAll();
    items.value = [items.value[0], { id: 3, name: "Renamed" }];
    expect(f.shown.value.map((item) => item.name)).toEqual(["Renamed", "Row 1"]);
    expect(f.ghostItem.value).toBe(items.value[1]);
    items.value = [items.value[0]];
    expect(f.shown.value).toEqual(items.value);
    expect(f.ghostItem.value).toBeNull();
    handlers.keydown({ key: "Escape", preventDefault: vi.fn() });
    await settleAll();
    expect(f.shown.value).toBe(items.value);
    expect(f.ghostItem.value).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  test("↑ / ↓ saves one place and keeps focus on the grip; at an edge, nothing", async () => {
    const { f, save, focus } = await flat();
    await f.nudge(2, -1);
    expect(save).toHaveBeenCalledWith([2, 1, 3]);
    expect(focus).toHaveBeenCalled();
    save.mockClear();
    await f.nudge(2, -1);
    expect(save).not.toHaveBeenCalled();
  });

  test("a press on a row that isn't there starts nothing", async () => {
    const { f } = await flat();
    f.pressRow(Number.NaN, pointer(30, 70));
    handlers.pointermove(pointer(30, 10));
    expect(f.movingId.value).toBeNull();
  });
});
