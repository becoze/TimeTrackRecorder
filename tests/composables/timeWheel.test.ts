// One looping number wheel (V3.4 T52, moved from filter/TimeScroller.vue): the rows shown around
// the picked one, and a click, key, mouse wheel or drag settling on a row, instantly or on a spring.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { nextTick, ref } from "vue";

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
let elapsed = 0;
function runUntilIdle() {
  for (let i = 0; i < 5000 && frames.size > 0; i++) {
    const due = frames;
    frames = new Map();
    elapsed += 16;
    for (const cb of due.values()) cb(performance.now() + elapsed);
  }
}

/** A wheel over `count` values starting at `start`; `reduceMotion` picks the instant or spring path. */
async function wheel(reduceMotion: boolean, count = 24, start = 9, row?: number, bounded = false) {
  vi.resetModules();
  const spring = await import("../../src/lib/timeline/spring");
  spring.setSettingsReduceMotion(reduceMotion);
  const { useTimeWheel } = await import("../../src/composables/useTimeWheel");
  const value = ref(start);
  const writes: number[] = [];
  const w = useTimeWheel(
    count,
    () => value.value,
    (n) => {
      writes.push(n);
      value.value = n;
    },
    row,
    bounded,
  );
  return { w, value, writes };
}

const pointer = (clientY: number) =>
  ({ clientY, pointerId: 1, currentTarget: { setPointerCapture: () => {} } }) as unknown as PointerEvent;
const scroll = (deltaY: number) => ({ deltaY, preventDefault: () => {} }) as unknown as WheelEvent;

beforeEach(() => {
  frames = new Map();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the rows", () => {
  test("three rows show on each side of the picked one, wrapping around", async () => {
    const { w } = await wheel(true, 24, 0);
    expect(w.slots.map((s) => s.index)).toEqual([21, 22, 23, 0, 1, 2, 3]);
    expect(w.shift).toBe(-32);
  });

  test("the picked row is on, its neighbours near, the rest far", async () => {
    const { w } = await wheel(true);
    expect([7, 8, 9, 10, 11].map((s) => w.tone(s))).toEqual(["far", "near", "on", "near", "far"]);
  });

  test("a value changed from outside moves the wheel to it", async () => {
    const { w, value } = await wheel(true);
    value.value = 3;
    await nextTick();
    expect(w.slots[3].index).toBe(3);
  });
});

describe("a station's taller rows (V3.4 T59)", () => {
  test("40px rows: the track shifts by one row, and a drag of two rows moves two values", async () => {
    const { w, writes } = await wheel(true, 24, 9, 40);
    expect(w.shift).toBe(-40);
    w.onDown(pointer(200));
    w.onMove(pointer(120));
    w.onUp();
    expect(writes[writes.length - 1]).toBe(11);
  });
});

describe("with reduced motion, every move is instant", () => {
  test("a click on a row picks it", async () => {
    const { w, writes } = await wheel(true);
    w.onClick(11);
    expect(writes).toEqual([11]);
  });

  test("the arrow keys move one row and wrap", async () => {
    const { w, writes } = await wheel(true, 24, 0);
    w.nudge(1);
    w.nudge(-1);
    w.nudge(-1);
    expect(writes).toEqual([1, 0, 23]);
  });

  test("the mouse wheel moves one row per notch", async () => {
    const { w, writes } = await wheel(true);
    w.onWheel(scroll(100));
    w.onWheel(scroll(-100));
    w.onWheel(scroll(-100));
    expect(writes).toEqual([10, 9, 8]);
  });
});

describe("with motion, a move settles on a spring", () => {
  test("a click picks the row once the spring rests", async () => {
    const { w, writes } = await wheel(false);
    w.onClick(11);
    expect(writes).toEqual([]);
    runUntilIdle();
    expect(writes).toEqual([11]);
  });

  test("stopping a move mid-way picks nothing", async () => {
    const { w, writes } = await wheel(false);
    w.onClick(11);
    w.stopAnim();
    runUntilIdle();
    expect(writes).toEqual([]);
  });

  test("the mouse wheel coasts forward, then settles on a row", async () => {
    const { w, writes } = await wheel(false);
    w.onWheel(scroll(100));
    runUntilIdle();
    expect(writes).toHaveLength(1);
    expect(writes[0]).toBeGreaterThan(9);
  });
});

test("duration rows stop at both ends and leave the surrounding slots blank", async () => {
  const { w, writes } = await wheel(true, 169, 0, 32, true);
  expect(w.slots[2].index).toBe(-1);
  w.onClick(-1);
  expect(w.slots[3].index).toBe(0);
  w.onDown(pointer(100));
  w.onMove(pointer(-6000));
  w.onUp();
  expect(writes[writes.length - 1]).toBe(168);
  expect(w.slots[4].index).toBe(-1);
});

describe("dragging", () => {
  test("a drag of two rows lands two rows on, and the click that ends it picks nothing", async () => {
    const { w, writes } = await wheel(false);
    w.onDown(pointer(100));
    w.onMove(pointer(36));
    w.onUp();
    w.onClick(9);
    runUntilIdle();
    expect(writes).toEqual([11]);
    w.onClick(12);
    runUntilIdle();
    expect(writes).toEqual([11, 12]);
  });

  test("a press that barely moves is a click, not a drag", async () => {
    const { w, writes } = await wheel(true);
    w.onDown(pointer(100));
    w.onMove(pointer(98));
    w.onUp();
    w.onClick(10);
    expect(writes).toEqual([10]);
  });

  test("moving without a press does nothing", async () => {
    const { w, writes } = await wheel(true);
    w.onMove(pointer(0));
    w.onUp();
    expect(w.slots[3].index).toBe(9);
    expect(writes).toEqual([]);
  });
});
