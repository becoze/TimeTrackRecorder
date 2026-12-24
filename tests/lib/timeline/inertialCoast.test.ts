// Characterization (V3.3 T43 Step 0): the two coasts whose stop functions T43 merges — the day
// rail's release coast and the canvas wheel coast — driven frame by frame with a fake clock.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { createReleaseCoast, createScrollCoast, isWheelNotch } from "../../../src/lib/timeline/inertialCoast";

let frames = new Map<number, FrameRequestCallback>();
let nextId = 1;
let now = 1000;
const cancelled: number[] = [];

/** Run the queued animation frames `n` times, 16 ms apart. */
function runFrames(n: number) {
  for (let i = 0; i < n; i++) {
    now += 16;
    const due = frames;
    frames = new Map();
    for (const cb of due.values()) cb(now);
  }
}

beforeEach(() => {
  frames = new Map();
  nextId = 1;
  now = 1000;
  cancelled.length = 0;
  vi.useFakeTimers();
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextId++;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    cancelled.push(id);
    frames.delete(id);
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("a full rail day counts as a wheel step without changing the canvas threshold", () => {
  const step = { deltaMode: 0, deltaY: -48 };
  expect(isWheelNotch(step)).toBe(false);
  expect(isWheelNotch(step, 48)).toBe(true);
  expect(isWheelNotch({ deltaMode: 0, deltaY: 100 }, 48)).toBe(true);
  expect(isWheelNotch({ deltaMode: 0, deltaY: 8 }, 48)).toBe(false);
  expect(isWheelNotch({ deltaMode: 1, deltaY: 3 }, 48)).toBe(true);
  expect(isWheelNotch({ deltaMode: 2, deltaY: -1 }, 48)).toBe(true);
});

describe("release coast (day rail)", () => {
  const make = (patch: { reduce?: boolean; wall?: number } = {}) => {
    const log: string[] = [];
    let pos = 0;
    const coast = createReleaseCoast({
      rate: 0.9,
      stopSpeed: 0.05,
      speedCap: 3,
      dwellMs: 200,
      applyDelta: (d) => {
        const next = pos + d;
        if (patch.wall != null && next > patch.wall) {
          pos = patch.wall;
          log.push(`wall ${pos.toFixed(2)}`);
          return false;
        }
        pos = next;
        log.push(`move ${pos.toFixed(2)}`);
        return true;
      },
      onCommit: () => log.push("commit"),
      reducedMotion: () => patch.reduce ?? false,
    });
    return { coast, log };
  };

  test("fling glides until slow, waits the dwell, then commits", () => {
    const { coast, log } = make();
    coast.fling(2);
    runFrames(80);
    vi.advanceTimersByTime(200);
    expect(log).toMatchSnapshot();
  });

  test("fling into a wall stops at once and commits after the dwell", () => {
    const { coast, log } = make({ wall: 40 });
    coast.fling(5);
    runFrames(20);
    vi.advanceTimersByTime(200);
    expect(log).toMatchSnapshot();
  });

  test("a grab during the glide cancels its frame and the commit", () => {
    const { coast, log } = make();
    coast.fling(2);
    runFrames(1);
    coast.cancel();
    expect(cancelled).toHaveLength(1);
    runFrames(10);
    vi.advanceTimersByTime(500);
    expect(log.includes("commit")).toBe(false);
    expect(log).toHaveLength(1);
  });

  test("a grab during the dwell drops the commit", () => {
    const { coast, log } = make();
    coast.fling(0.01);
    vi.advanceTimersByTime(100);
    coast.cancel();
    vi.advanceTimersByTime(500);
    expect(log).toEqual([]);
  });

  test("Reduce motion: no glide, commit after the dwell; dispose stops everything", () => {
    const reduced = make({ reduce: true });
    reduced.coast.fling(2);
    expect(frames.size).toBe(0);
    vi.advanceTimersByTime(200);
    expect(reduced.log).toEqual(["commit"]);

    const disposed = make();
    disposed.coast.fling(2);
    runFrames(2);
    disposed.coast.dispose();
    disposed.coast.fling(2);
    runFrames(5);
    vi.advanceTimersByTime(500);
    expect(disposed.log).toHaveLength(2);
    expect(cancelled).toHaveLength(1);
  });
});

describe("scroll coast (canvas wheel)", () => {
  const make = (max = 1000, blocked = () => false) => {
    const tops: number[] = [];
    let top = 500;
    const coast = createScrollCoast({
      getTop: () => top,
      setTop: (t) => {
        top = t;
        tops.push(Math.round(t * 100) / 100);
      },
      getMax: () => max,
      blocked,
    });
    return { coast, tops };
  };

  test("one notch moves at once, then glides about as far again", () => {
    const { coast, tops } = make();
    coast.wheel(100, now);
    runFrames(200);
    expect(tops).toMatchSnapshot();
  });

  test("a burst keeps the sampled speed", () => {
    const { coast, tops } = make();
    coast.wheel(40, now);
    now += 16;
    coast.wheel(40, now);
    now += 16;
    coast.wheel(40, now);
    runFrames(200);
    expect(tops).toMatchSnapshot();
  });

  test("the glide stops at the end of the page", () => {
    const { coast, tops } = make(620);
    coast.wheel(100, now);
    runFrames(50);
    expect(tops[tops.length - 1]).toBe(620);
    expect(frames.size).toBe(0);
  });

  test("stop() mid-glide cancels the frame; blocked stops it on the next frame or wheel", () => {
    const stopped = make();
    stopped.coast.wheel(100, now);
    runFrames(2);
    stopped.coast.stop();
    expect(cancelled).toHaveLength(1);
    const before = stopped.tops.length;
    runFrames(10);
    expect(stopped.tops).toHaveLength(before);

    let block = false;
    const gated = make(1000, () => block);
    gated.coast.wheel(100, now);
    runFrames(2);
    block = true;
    const moved = gated.tops.length;
    runFrames(5);
    gated.coast.wheel(100, now);
    expect(gated.tops).toHaveLength(moved);
    expect(frames.size).toBe(0);
  });
});
