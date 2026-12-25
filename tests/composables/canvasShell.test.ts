// The canvas shell both canvases share (V3.3 T41), driven like the app drives it: a scroll
// element's pointer events, animation frames run by hand, a recording 2D context.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { effectScope, ref, watch, type EffectScope } from "vue";
import { useCanvasShell, type CanvasShellOptions } from "../../src/composables/useCanvasShell";
import type { DropCommit, StationColumns } from "../../src/lib/timeline/stationMoves";
import type { CreateMethod } from "../../src/composables/useCreateMethod";
import type { CanvasEntry, LaneBand } from "../../src/lib/timeline/canvasKit/bands";
import { columnEdgeX } from "../../src/lib/timeline/canvasKit/columnGuide";
import { laneSpineX, stationX } from "../../src/lib/timeline/canvasKit/laneGeometry";
import { newLineLanding, slotsNear } from "../../src/lib/timeline/lineColumns";
import { ghostPath } from "../../src/lib/timeline/joinPicker";
import { stretchOf } from "../../src/lib/timeline/linePath";
import { planDragCommit } from "../../src/lib/timeline/planMath";
import { setSettingsReduceMotion } from "../../src/lib/timeline/spring";
import { recordingCtx, stubTokens } from "../support/canvas";

/** 100% zoom, 1000 px viewport: a day is 3000 px, so minute m sits at y = m × 25 / 12. */
const VH = 1000;
const PX_PER_MIN = (VH * 3) / 1440;
const y = (minutes: number) => minutes * PX_PER_MIN;

/** `col`: stored [start, end] columns (V3.4 T62); omitted = not placed (the shell packs it). `plan`: a plan member. */
type Row = { id: number; start: number; end: number; topic: string; col?: [number, number]; slot?: [number, number]; plan?: boolean };

/** Bands painted before the test's own (Home paints one per day); none unless a test sets them. */
const noBands = (_top: number): LaneBand<Row>[] => [];
let bandsBefore = noBands;
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
function runFrames(n = 1) {
  for (let i = 0; i < n; i++) {
    const due = frames;
    frames = new Map();
    for (const cb of due.values()) cb(performance.now());
  }
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function fakeScrollEl() {
  const listeners = new Map<string, (e: unknown) => unknown>();
  const el = {
    clientWidth: 400,
    clientHeight: VH,
    scrollTop: 0,
    scrollHeight: 20 * VH,
    style: { cursor: "" },
    classList: { add() {}, remove() {} },
    addEventListener: (type: string, fn: (e: unknown) => unknown) => listeners.set(type, fn),
    removeEventListener() {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    setPointerCapture() {},
    focus() {},
  };
  const pointer = (clientX: number, clientY: number) => ({ button: 0, pointerId: 1, clientX, clientY });
  return {
    el: el as unknown as HTMLElement,
    down: (x: number, yy: number) => listeners.get("pointerdown")?.(pointer(x, yy)),
    move: (x: number, yy: number) => listeners.get("pointermove")?.(pointer(x, yy)),
    up: (x: number, yy: number) => listeners.get("pointerup")?.(pointer(x, yy)),
    cancel: (x: number, yy: number) => listeners.get("pointercancel")?.(pointer(x, yy)),
    dbl: (x: number, yy: number) => listeners.get("dblclick")?.(pointer(x, yy)),
    wheel: (deltaY: number, deltaMode = 0) =>
      listeners.get("wheel")?.({ deltaY, deltaMode, ctrlKey: false, metaKey: false, clientY: 0, preventDefault() {} }),
  };
}

let scope: EffectScope;

beforeEach(() => {
  stubTokens();
  frames = new Map();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("window", { devicePixelRatio: 1, addEventListener() {}, removeEventListener() {} });
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
  vi.spyOn(console, "warn").mockImplementation(() => {}); // onUnmounted outside a component
  setSettingsReduceMotion(true); // settle springs land at once
});

afterEach(() => {
  bandsBefore = noBands;
  scope?.stop();
  setSettingsReduceMotion(false);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mountShell(rows: Row[], patch: Partial<CanvasShellOptions<Row>> = {}) {
  const scroll = fakeScrollEl();
  const { ctx, log } = recordingCtx();
  const canvas = { width: 0, height: 0, style: {}, getContext: () => ctx } as unknown as HTMLCanvasElement;
  const calls: string[] = [];
  const persisted: { start: number; end: number }[] = [];
  const created: [number, number][] = [];
  const createdColumns: StationColumns[] = [];
  const columnSaves: [number, number, number][] = [];
  const settledColumns: ({ startCol: number; endCol: number; startSlot: number; endSlot: number } | undefined)[] = [];
  /** 100%: a minute is 4+ px, so the shell snaps to 1 minute; 10%: under 1.5 px, so 5 (T60). */
  const zoom = ref(100);
  /** What the shell asked of the camera (V3.4 T77), and a scroll it has yet to take. */
  const cameraCalls: string[] = [];
  const scrollRequestId = ref(0);
  let pending: number | null = null;
  const requestScroll = (top: number) => {
    pending = top;
    scrollRequestId.value += 1;
  };

  const entry = (row: Row): CanvasEntry<Row> => {
    // As the canvases do: dragged, settling or growing, else stored.
    const moving = shell.movingSpan(row.id);
    const live = moving ? { start: moving.startAbs, end: moving.endAbs } : row;
    return {
      id: row.id,
      row,
      colour: "#4670F6",
      topic: row.topic,
      startAbs: live.start,
      endAbs: live.end,
      seg: {
        startMinutes: live.start,
        endMinutes: live.end,
        isDot: live.end === live.start,
        openTop: false,
        openBottom: false,
        labelled: true,
      },
      startCol: row.col?.[0] ?? null,
      endCol: row.col?.[1] ?? null,
      turnMin: null,
      startSlot: row.slot?.[0] ?? 0,
      endSlot: row.slot?.[1] ?? 0,
      endHitR: 14,
    };
  };
  const band = (top: number): LaneBand<Row> => ({
    days: [{ index: 0, top: -top }],
    dayStartAbs: 0,
    entries: rows.map(entry),
    ownsJunction: () => true,
    yAt: (m) => y(m) - top,
  });

  const options: CanvasShellOptions<Row> = {
    scrollEl: ref(scroll.el),
    canvasEl: ref(canvas),
    camera: {
      zoomPercent: zoom,
      viewportHeight: ref(VH),
      contentHeight: ref(20 * VH),
      scrollRequestId,
      dayPickActive: ref(false),
      axisChromeVisible: ref(true),
      setViewportHeight() {},
      setScrollTop() {},
      syncFocusedFromScroll() {},
      nudgeZoom() {},
      takePendingScroll: () => {
        const top = pending;
        pending = null;
        return top;
      },
      scrollBy: (d) => cameraCalls.push(`scrollBy:${d}`),
      stopScrollAnim: () => cameraCalls.push("stop"),
    },
    clock: {
      absAtY: (contentY) => contentY / PX_PER_MIN,
      clamp: (abs) => Math.max(0, Math.min(10_000, abs)),
      maxAbs: () => 10_000,
    },
    contentYAtAbs: (abs) => y(abs),
    bands: {
      gridDays: () => [{ index: 0, top: 0 }],
      paintBands: (top) => [...bandsBefore(top), band(top)],
      bandAtY: () => band(0),
      bandAtAbs: () => band(0),
    },
    grid: {
      labelKey: (d, h) => `${d}|${h}`,
      labelText: (_d, h) => `${h}h`,
      hourLine: () => ({ stroke: "ghost", alpha: 0.5, width: 1, dash: [] }),
      dayBottomWidth: () => 1.75,
    },
    stamp: (abs) => `t${abs}`,
    createMethod: ref<CreateMethod>("draw"),
    precisionBusy: ref(false),
    selectedId: () => null,
    storedSpan: (id) => {
      const row = rows.find((r) => r.id === id);
      return row
        ? { startAbs: row.start, endAbs: row.end, keepDoing: false, inPlan: !!row.plan, startCol: row.col?.[0] ?? null, endCol: row.col?.[1] ?? null, startSlot: row.slot?.[0] ?? 0, endSlot: row.slot?.[1] ?? 0, turnMin: null }
        : null;
    },
    persistCreate: async (start, end, aim) => {
      created.push([start, end]);
      createdColumns.push(aim);
      return { id: 99 };
    },
    persistColumns: async (id, c) => {
      columnSaves.push([id, c.startCol, c.endCol]);
    },
    persistSettle: async (settled) => {
      persisted.push({ start: settled.commitStartAbs, end: settled.commitEndAbs });
      settledColumns.push(settled.columns);
    },
    onSelect: (id) => calls.push(`select:${id}`),
    onEmptyDown: () => calls.push("empty"),
    onCreated: (id) => calls.push(`created:${id}`),
    hooks: {
      beginFrame: () => calls.push("beginFrame"),
      afterBand: () => calls.push("afterBand"),
      afterBodies: () => calls.push("afterBodies"),
    },
    ...patch,
  };

  scope = effectScope();
  const shell = scope.run(() => useCanvasShell(options))!;
  shell.attach();
  return { shell, options, scroll, log, calls, persisted, created, createdColumns, columnSaves, settledColumns, zoom, cameraCalls, requestScroll };
}

/** Drag a row's body by `minutes` (a vertical move, no lane change). */
async function dragBody(s: ReturnType<typeof mountShell>, atMinute: number, minutes: number) {
  const x = laneSpineX(0);
  s.scroll.down(x, y(atMinute));
  s.scroll.move(x, y(atMinute + minutes));
  await s.scroll.up(x, y(atMinute + minutes));
  runFrames(2); // the settle lands, then saves
  await flush();
}

/** Press a station at (column, minute), drag to another, release; frames and saves run. */
async function dragStation(s: ReturnType<typeof mountShell>, from: [number, number], to: [number, number]) {
  s.scroll.down(laneSpineX(from[0]), y(from[1]));
  s.scroll.move(laneSpineX(to[0]), y(to[1]));
  await s.scroll.up(laneSpineX(to[0]), y(to[1]));
  runFrames(2);
  await flush();
}

describe("useCanvasShell", () => {
  test("movingSpan: the drag preview while held, the settle spring after release, null at rest (T46)", async () => {
    const s = mountShell([
      { id: 1, start: 300, end: 360, topic: "A" },
      { id: 2, start: 600, end: 660, topic: "B" },
    ]);
    s.shell.startLoop();
    const x = laneSpineX(0);
    expect(s.shell.movingSpan(1)).toBeNull();
    s.scroll.down(x, y(330));
    s.scroll.move(x, y(352));
    const m = s.shell.manip.value!;
    expect(s.shell.movingSpan(1)).toEqual({ startAbs: m.previewStartAbs, endAbs: m.previewEndAbs });
    expect(s.shell.movingSpan(2)).toBeNull();
    await s.scroll.up(x, y(352));
    expect(s.persisted).toEqual([{ start: 322, end: 382 }]); // saved at release (T62 A13.4)
    await flush();
    runFrames(2);
    expect(s.shell.movingSpan(1)).toBeNull(); // at rest (reduced motion here: no glide)
  });

  test("the column guide shows while a drag runs, numbering the columns, and goes at the drop (T69 Q14, Q17)", async () => {
    setSettingsReduceMotion(true); // no fade: on and off at once
    const s = mountShell([{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }]);
    s.shell.startLoop();
    s.scroll.down(laneSpineX(0), y(330));
    s.scroll.move(laneSpineX(2), y(330));
    s.log.length = 0;
    runFrames(1);
    const numbers = () => s.log.filter((l) => /^fillText\(\d,/.test(l));
    // Each number on its main lane (V3.4 T75 Q1): columns 0 and 4, 128px off, are past the 120px spotlight.
    expect(numbers().map((l) => l.slice(9, 10))).toEqual(["1", "2", "3"]);
    await s.scroll.up(laneSpineX(2), y(330));
    runFrames(2);
    await flush();
    s.log.length = 0;
    runFrames(1);
    expect(numbers()).toEqual([]);
  });

  test("the guide's edges lie over every day's background, under the activities; its numbers over them (T69 Q15; V3.4 T75 F1)", () => {
    setSettingsReduceMotion(true);
    // Home paints a band per day: one for the day above comes first, then the pointer's day fills its own.
    bandsBefore = (top) => [{ days: [{ index: -1, top: -top - 1200 }], dayStartAbs: -1440, entries: [], ownsJunction: () => true, yAt: (m) => m }];
    const s = mountShell([{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }]);
    s.shell.startLoop();
    s.scroll.down(laneSpineX(0), y(330));
    s.scroll.move(laneSpineX(2), y(330));
    s.log.length = 0;
    runFrames(1);
    const dayFills = s.log.map((l, i) => (l.startsWith("fillRect(68,") ? i : -1)).filter((i) => i >= 0);
    const firstNumber = s.log.findIndex((l) => /^fillText\(\d,/.test(l));
    const firstEdge = s.log.findIndex((l) => l.startsWith(`moveTo(${Math.round(columnEdgeX(1)) + 0.5},`));
    const firstRail = s.log.indexOf("lineWidth=10");
    expect(dayFills.length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...dayFills)).toBeLessThan(firstEdge);
    expect(firstEdge).toBeLessThan(firstRail);
    expect(firstRail).toBeLessThan(firstNumber);
  });

  test("the guide also shows while a station is dragged, and while a new Line is drawn (T69 Q14)", async () => {
    setSettingsReduceMotion(true);
    const numbers = (log: string[]) => log.filter((l) => /^fillText\(\d,/.test(l)).length;
    const s = mountShell([{ id: 1, start: 300, end: 420, topic: "A", col: [0, 0] }]);
    s.shell.startLoop();
    s.scroll.down(laneSpineX(0), y(420)); // the end station
    s.scroll.move(laneSpineX(1), y(440));
    s.log.length = 0;
    runFrames(1);
    expect(numbers(s.log)).toBeGreaterThan(0);
    await s.scroll.up(laneSpineX(1), y(440));

    scope?.stop();
    const draw = mountShell([]);
    draw.shell.startLoop();
    draw.scroll.down(laneSpineX(1), y(600));
    draw.scroll.move(laneSpineX(1), y(660));
    draw.log.length = 0;
    const landingBand = vi.spyOn(draw.options.bands, "bandAtAbs");
    runFrames(1);
    expect(numbers(draw.log)).toBeGreaterThan(0);
    expect(landingBand).toHaveBeenCalledTimes(1);
    await draw.scroll.up(laneSpineX(1), y(660));
  });

  test("one position read per request, with new columns visible on the next request", () => {
    const row: Row = { id: 1, start: 300, end: 360, topic: "Run" };
    const s = mountShell([row]);
    const reads = vi.spyOn(s.options, "storedSpan");
    expect(s.shell.displayedX(1)).toBeNull();
    row.col = [2, 3];
    expect(s.shell.displayedX(1)).toMatchObject({ startX: laneSpineX(2), endX: laneSpineX(3) });
    expect(reads).toHaveBeenCalledTimes(2);
  });

  test("a frame: hooks around the bands, grid labels and every row painted", () => {
    const s = mountShell([{ id: 1, start: 300, end: 360, topic: "Run" }]);
    s.shell.startLoop();
    runFrames(1);
    expect(s.calls).toEqual(["beginFrame", "afterBand", "afterBodies"]);
    expect(s.log).toContain("fillText(Run,126,639)");
    expect(s.log).toContain("fillText(t300 – t360,126,653)");
    expect(s.log).toContain("fillText(0h,58,0)");
  });

  test("a drag commits through the soft-join snap: the end joins the row 3 minutes away", async () => {
    const s = mountShell([
      { id: 1, start: 300, end: 360, topic: "A" },
      { id: 2, start: 370, end: 420, topic: "B" },
    ]);
    await dragBody(s, 330, 7);
    expect(s.calls).toContain("select:1");
    expect(s.persisted).toEqual([{ start: 310, end: 370 }]);
  });

  test("a plan member moved 7 minutes commits a plan shift at the zoom's unit (7, or 5 zoomed out), with no soft join", async () => {
    const rows = [
      { id: 1, start: 300, end: 360, topic: "A" },
      { id: 2, start: 370, end: 420, topic: "B" },
    ];
    const commitSnap: CanvasShellOptions<Row>["commitSnap"] = (m, step) => (m.id === 1 ? planDragCommit(m, step) : null);
    const fine = mountShell(rows, { commitSnap });
    await dragBody(fine, 330, 7);
    expect(fine.persisted).toEqual([{ start: 307, end: 367 }]);
    scope?.stop();
    const coarse = mountShell(rows, { commitSnap });
    coarse.zoom.value = 10;
    await dragBody(coarse, 330, 7);
    expect(coarse.persisted).toEqual([{ start: 305, end: 365 }]);
  });

  test("a plan member's end does not resize: commitSnap 'skip' settles and saves nothing", async () => {
    const s = mountShell([{ id: 1, start: 300, end: 360, topic: "A" }], { commitSnap: () => "skip" });
    const x = laneSpineX(0);
    s.scroll.down(x, y(300)); // the start disc
    s.scroll.move(x, y(320));
    await s.scroll.up(x, y(320));
    runFrames(2);
    await flush();
    expect(s.persisted).toEqual([]);
  });

  test("drawing on empty space creates the span snapped to the zoom's unit and settles it to its lane", async () => {
    const draw = async (zoom: number) => {
      scope?.stop();
      const s = mountShell([{ id: 1, start: 300, end: 360, topic: "A" }]);
      s.zoom.value = zoom;
      const x = laneSpineX(2);
      s.scroll.down(x, y(501.4));
      s.scroll.move(x, y(558.6));
      await s.scroll.up(x, y(558.6));
      return [s.calls, s.created, s.createdColumns];
    };
    // The column it was drawn in goes with it; the store nudges it to a free one (V3.4 T62 Q15).
    const col2 = { startCol: 2, endCol: 2, startSlot: 0, endSlot: 0 };
    expect(await draw(100)).toEqual([["empty", "created:99"], [[501, 559]], [col2]]);
    expect(await draw(10)).toEqual([["empty", "created:99"], [[500, 560]], [col2]]);
  });

  describe("a Line created across columns (V3.4 T73)", () => {
    const aims = (startCol: number, endCol: number) => ({ startCol, endCol, startSlot: 0, endSlot: 0 });

    test("drawn: each station's column goes with it, the press's and the release's (Q1)", async () => {
      const s = mountShell([]);
      s.scroll.down(laneSpineX(1), y(500));
      s.scroll.move(laneSpineX(3), y(560));
      await s.scroll.up(laneSpineX(3), y(560));
      expect([s.created, s.createdColumns]).toEqual([[[500, 560]], [aims(1, 3)]]);
    });

    test("drawn upward: each station keeps its own point's column, the press the end's (Q5)", async () => {
      const s = mountShell([]);
      s.scroll.down(laneSpineX(3), y(560));
      s.scroll.move(laneSpineX(1), y(500));
      await s.scroll.up(laneSpineX(1), y(500));
      expect([s.created, s.createdColumns]).toEqual([[[500, 560]], [aims(1, 3)]]);
    });

    test("by precision, the end clicked before the start: each click keeps its column (Q1, Q5)", async () => {
      const s = mountShell([], { createMethod: ref<CreateMethod>("precision") });
      s.scroll.down(laneSpineX(3), y(560));
      await s.scroll.up(laneSpineX(3), y(560));
      s.scroll.down(laneSpineX(1), y(500));
      await s.scroll.up(laneSpineX(1), y(500));
      await flush();
      expect([s.created, s.createdColumns]).toEqual([[[500, 560]], [aims(1, 3)]]);
    });
  });

  // V3.4 T73 Q9 – Q16: the ghost moves like a held station drag; on release it becomes the row, which settles as it draws out (T70's enter).
  describe("the create ghost (V3.4 T73 Q9 – Q16)", () => {
    /** Motion on, frames 16 ms apart; `rings(abs)`: the X of every ring painted at that minute. */
    function rig(rows: Row[], patch: Partial<CanvasShellOptions<Row>> = {}, motion = true) {
      const s = mountShell(rows, patch);
      setSettingsReduceMotion(!motion);
      let t = 10_000;
      vi.spyOn(performance, "now").mockImplementation(() => t);
      s.shell.startLoop();
      const frame = () => {
        t += 16;
        s.log.length = 0;
        s.shell.invalidate();
        runFrames(1);
        return s.log;
      };
      const settle = (n = 60) => {
        for (let i = 0; i < n; i++) frame();
        return s.log;
      };
      const rings = (abs: number) =>
        s.log
          .filter((l) => l.startsWith("arc(") || l.startsWith("translate("))
          .map((l) => l.slice(l.indexOf("(") + 1, -1).split(",").map(Number))
          .filter((a) => Math.abs(a[1] - y(abs)) < 0.5 && a[0] !== 0)
          .map((a) => Math.round(a[0] * 10) / 10);
      return { ...s, frame, settle, rings };
    }
    const near = (xs: number[], x: number) => xs.some((v) => Math.abs(v - x) < 1);

    test("held, the pointer's station is at the pointer, not its column; the column guide alone shows the landing (Q9)", () => {
      const s = rig([]);
      const pointerX = stationX(3, 0) + 9; // in column 3, off its track
      s.scroll.down(stationX(1, 0), y(200));
      s.scroll.move(pointerX, y(260));
      s.settle();
      expect(near(s.rings(260), pointerX)).toBe(true);
      expect(near(s.rings(260), stationX(3, 0))).toBe(false);
      expect(s.log.some((l) => l.startsWith("fillText(3,"))).toBe(true); // the guide's column number
    });

    test("the guide marks the column the store lands the end in: a full column sends it to the nearest with room (Q9, T73 Q2)", () => {
      const full: Row[] = [-1, 0, 1].map((slot, i) => ({ id: i + 1, start: 200, end: 320, topic: `R${i}`, col: [3, 3], slot: [slot, slot] }));
      const s = rig(full);
      s.scroll.down(stationX(1, 0), y(200));
      s.scroll.move(stationX(3, 0), y(260));
      s.settle();
      const styleBefore = (text: string) => {
        const i = s.log.findIndex((l) => l.startsWith(`fillText(${text},`));
        return s.log.slice(0, i).reverse().find((l) => l.startsWith("fillStyle="));
      };
      const others = full.map((r) => ({ col: 3, slot: r.slot![0], start: r.start, end: r.end }));
      const store = newLineLanding({ start: 200, end: 260 }, { col: 1, order: () => slotsNear(0) }, { col: 3, order: () => slotsNear(0) }, others);
      expect(store.endCol).toBe(2);
      expect(styleBefore("2")).not.toEqual(styleBefore("3")); // the landing's number in Ink, the pointer's column not
      expect(styleBefore("2")).not.toEqual(styleBefore("4"));
    });

    test("crossing a column edge, the end glides with the pointer: no jump of a column (Q9)", () => {
      const s = rig([]);
      s.scroll.down(stationX(1, 0), y(200));
      s.scroll.move(stationX(1, 0) + 20, y(260));
      s.settle();
      const before = s.rings(260);
      s.scroll.move(stationX(1, 0) + 30, y(260)); // past column 1's edge
      s.frame();
      const after = s.rings(260);
      expect(after).toHaveLength(1);
      expect(Math.abs(after[0] - before[0])).toBeLessThan(11); // at most the pointer's own 10 px
    });

    test("a draw's start ring appears at the press and eases onto its station (Q14)", () => {
      const s = rig([]);
      const pressX = stationX(1, 0) + 9;
      s.scroll.down(pressX, y(200));
      s.scroll.move(pressX, y(260));
      s.frame();
      expect(near(s.rings(200), pressX)).toBe(true);
      s.settle();
      expect(near(s.rings(200), stationX(1, 0))).toBe(true);
    });

    test("released, the ghost stays until the row is saved; then the ghost becomes the row: its end eases from the click onto its track as it draws out (Q15, Q16)", async () => {
      const rows: Row[] = [];
      let land: () => void = () => {};
      const s = rig(rows, {
        persistCreate: (start, end, aim) =>
          new Promise((resolve) => {
            land = () => {
              rows.push({ id: 99, start, end, topic: "untitled", col: [aim.startCol, aim.endCol] });
              s.shell.rowsPresence({ entered: [99], left: [] }); // the store's announce
              resolve({ id: 99 });
            };
          }),
      });
      const pointerX = stationX(3, 0) + 9;
      s.scroll.down(stationX(1, 0), y(200));
      s.scroll.move(pointerX, y(260));
      s.settle();
      const up = s.scroll.up(pointerX, y(260));
      s.frame();
      expect(near(s.rings(260), pointerX)).toBe(true); // the write in flight: the ghost still shows
      land();
      await up;
      await flush();
      s.frame();
      const first = s.shell.displayedX(99);
      s.frame();
      const next = s.shell.displayedX(99);
      s.settle();
      const rest = s.shell.displayedX(99);
      // The ghost became the row (Q16): its end from the click, 9 px off its track, easing on as it draws out.
      expect((first?.endX ?? 0) - (rest?.endX ?? 0)).toBeCloseTo(9, 0);
      expect(next?.endX).toBeLessThan(first?.endX ?? 0);
      expect(next?.endX).toBeGreaterThan(rest?.endX ?? 0);
      expect(first?.startX).toBeCloseTo(rest?.startX ?? 0, 0); // its start already on its station
      expect(first?.bendMin).toBeCloseTo(rest?.bendMin ?? 0, 0); // the bend where the ghost showed it
      expect(near(s.rings(200), stationX(1, 0))).toBe(true); // drawn out, whole, in its columns
      expect(near(s.rings(260), stationX(3, 0))).toBe(true);
    });

    test("drawn upward: the press is the end and eases onto the end's station; the row lands in both columns, each station from where it showed (Q5, Q14, Q16)", async () => {
      const rows: Row[] = [{ id: 1, start: 100, end: 150, topic: "Other", col: [0, 0] }];
      const s = rig(rows, {
        persistCreate: async (start, end, aim) => {
          rows.push({ id: 99, start, end, topic: "untitled", col: [aim.startCol, aim.endCol] });
          s.shell.rowsPresence({ entered: [99], left: [] });
          return { id: 99 };
        },
      });
      const pressX = stationX(3, 0) + 9;
      const pointerX = stationX(1, 0) + 9;
      s.scroll.down(pressX, y(260));
      s.scroll.move(pointerX, y(200)); // upward: the pointer is the start
      s.settle();
      expect(near(s.rings(260), stationX(3, 0))).toBe(true); // the press, now the end, on its station
      expect(near(s.rings(200), pointerX)).toBe(true); // the start at the pointer
      expect(s.log.some((l) => l.startsWith("fillText(1,"))).toBe(true); // the guide, on the start's column
      await s.scroll.up(pointerX, y(200));
      await flush();
      s.frame();
      const first = s.shell.displayedX(99);
      s.settle();
      const rest = s.shell.displayedX(99);
      expect((first?.startX ?? 0) - (rest?.startX ?? 0)).toBeCloseTo(9, 0); // the release, now the row's start, eases on (Q16)
      expect(first?.endX).toBeCloseTo(rest?.endX ?? 0, 0); // the press, the row's end, already on its station
      expect(near(s.rings(200), stationX(1, 0))).toBe(true);
      expect(near(s.rings(260), stationX(3, 0))).toBe(true);
      expect(near(s.rings(100), stationX(0, 0))).toBe(true); // the other row, as it was
    });

    test("precision: the start ring follows the held pointer, eases onto its station on release, and the Line follows the hover (Q11, Q12)", async () => {
      const s = rig([], { createMethod: ref<CreateMethod>("precision") });
      const clickX = stationX(1, 0) + 9;
      s.scroll.down(clickX, y(200));
      s.settle();
      expect(near(s.rings(200), clickX)).toBe(true); // held: at the pointer
      await s.scroll.up(clickX, y(200));
      s.settle();
      expect(near(s.rings(200), stationX(1, 0))).toBe(true); // placed: on its station
      expect(s.log.some((l) => l.startsWith("fillText(Start"))).toBe(false); // no black disc and its text
      const hoverX = stationX(3, 0) + 9;
      s.scroll.move(hoverX, y(260)); // no button: the hover
      s.settle();
      expect(near(s.rings(260), hoverX)).toBe(true);
      expect(near(s.rings(200), stationX(1, 0))).toBe(true);
      expect(s.log.some((l) => l.startsWith("fillText(3,"))).toBe(true); // the guide
    });

    test("reduced motion: the ghost at the pointer and its start on its station at once; the row whole in its column at once (Q13, Q15)", async () => {
      const rows: Row[] = [];
      const s = rig(rows, {
        persistCreate: async (start, end, aim) => {
          rows.push({ id: 99, start, end, topic: "untitled", col: [aim.startCol, aim.endCol] });
          s.shell.rowsPresence({ entered: [99], left: [] });
          return { id: 99 };
        },
      }, false);
      const pointerX = stationX(3, 0) + 9;
      s.scroll.down(stationX(1, 0) + 9, y(200));
      s.scroll.move(pointerX, y(260));
      s.frame();
      expect(near(s.rings(260), pointerX)).toBe(true);
      expect(near(s.rings(200), stationX(1, 0))).toBe(true);
      await s.scroll.up(pointerX, y(260));
      await flush();
      s.frame();
      expect(near(s.rings(260), stationX(3, 0))).toBe(true); // whole, at once
      expect(near(s.rings(260), pointerX)).toBe(false);
    });
  });

  test("cancelling a sideways drag discards the preview and the next drag starts at the stored position", async () => {
    const s = mountShell([{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }]);
    s.scroll.down(laneSpineX(0), y(330));
    s.scroll.move(laneSpineX(2), y(350));
    expect(s.shell.manip.value).toMatchObject({ laneMoved: true, previewSpineX: laneSpineX(2) });
    s.scroll.cancel(laneSpineX(2), y(350));
    await s.scroll.up(laneSpineX(2), y(350));
    expect(s.shell.manip.value).toBeNull();
    expect(s.persisted).toEqual([]);
    expect(s.columnSaves).toEqual([]);

    await dragBody(s, 330, 10);
    expect(s.persisted).toEqual([{ start: 310, end: 370 }]);
    expect(s.settledColumns).toEqual([undefined]);
  });

  test("a join ring grows while aiming and, on release, shrinks from there: it never blinks out and pops back (V3.4 T62)", async () => {
    const rows: Row[] = [
      { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] },
      { id: 2, start: 400, end: 460, topic: "B", col: [0, 0] },
    ];
    const s = mountShell(rows, {
      persistSettle: async (settled) => {
        rows[1].start = settled.commitStartAbs;
        rows[1].end = settled.commitEndAbs;
      },
    });
    setSettingsReduceMotion(false);
    let t = 10_000;
    vi.spyOn(performance, "now").mockImplementation(() => t);
    s.shell.startLoop();
    /** The biggest circle drawn this frame (the join ring when one shows). */
    const ring = () => {
      t += 16;
      s.log.length = 0;
      s.shell.invalidate();
      runFrames(1);
      const rs = s.log.filter((l) => l.startsWith("arc(")).map((l) => Number(l.slice(4).split(",")[2]));
      return Math.round(Math.max(0, ...rs) * 10) / 10;
    };
    const x = laneSpineX(0);
    s.scroll.down(x, y(430));
    s.scroll.move(x, y(392)); // B starts at 362: 2 minutes from A's end
    const aim = Array.from({ length: 20 }, ring);
    await s.scroll.up(x, y(392));
    const after: number[] = [];
    for (let i = 0; i < 30; i++) {
      after.push(ring());
      await flush();
    }
    expect(aim[0]).toBeLessThan(12); // it grows…
    expect(Math.max(...aim)).toBeGreaterThan(18); // …to about twice its size
    expect(after[0]).toBeGreaterThan(15); // still enlarged on the first frame after release
    const firstSmall = after.findIndex((r) => r < 10);
    expect(firstSmall).toBeGreaterThan(2); // it shrinks over several frames…
    for (let i = 1; i <= firstSmall; i++) expect(after[i]).toBeLessThanOrEqual(after[i - 1]); // …never growing back first
  });

  /** A and B in one column; B is dragged by its body. Timed frames, motion on; `ring()` paints one frame. */
  function joinRig() {
    const rows: Row[] = [
      { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] },
      { id: 2, start: 400, end: 460, topic: "B", col: [0, 0] },
    ];
    const s = mountShell(rows);
    setSettingsReduceMotion(false);
    let t = 10_000;
    vi.spyOn(performance, "now").mockImplementation(() => t);
    s.shell.startLoop();
    /** The biggest circle painted this frame (a join ring when one shows), px. */
    const ring = () => {
      t += 16;
      s.log.length = 0;
      s.shell.invalidate();
      runFrames(1);
      const rs = s.log.filter((l) => l.startsWith("arc(")).map((l) => Number(l.slice(4).split(",")[2]));
      return Math.max(0, ...rs);
    };
    const x = laneSpineX(0);
    s.scroll.down(x, y(430));
    /** Move B so its start sits at `minute`, then paint `frames` frames. */
    const startAt = (minute: number, frames: number) => {
      s.scroll.move(x, y(430 + minute - 400));
      return Array.from({ length: frames }, ring);
    };
    return { startAt };
  }

  test("an aim after the ring vanished grows from normal size again (B8, video 2)", () => {
    const { startAt } = joinRig();
    expect(Math.max(...startAt(362, 25))).toBeGreaterThan(18); // aimed: enlarged
    const away = startAt(390, 15); // dragged clear (the Line follows on its spring)
    expect(away[away.length - 1]).toBeLessThan(9); // no ring once it is out of reach
    const again = startAt(362, 25);
    expect(again[0]).toBeLessThan(12); // starts at normal size…
    expect(Math.max(...again)).toBeGreaterThan(18); // …and grows
  });

  test("passing through the exact minute keeps the aim: no shrink, no replay (B8, video 3)", () => {
    const { startAt } = joinRig();
    startAt(362, 25);
    const through = [...startAt(360, 8), ...startAt(358, 8)];
    for (const r of through) expect(r).toBeGreaterThan(16);
  });

  /** Drag row 1's body sideways (and `minutes` down) from column 0 to `toCol`, then let it settle. */
  async function dragSideways(s: ReturnType<typeof mountShell>, toCol: number, minutes = 0) {
    s.scroll.down(laneSpineX(0), y(330));
    s.scroll.move(laneSpineX(toCol), y(330 + minutes));
    await s.scroll.up(laneSpineX(toCol), y(330 + minutes));
    runFrames(2);
    await flush();
  }

  test("a sideways drop saves the column at the drop; nothing else moves (V3.4 T62 Q16, Q30; T69 Q40)", async () => {
    const rows: Row[] = [
      { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] },
      { id: 2, start: 300, end: 360, topic: "B", col: [1, 1] },
    ];
    const free = mountShell(rows);
    await dragSideways(free, 3);
    expect(free.columnSaves).toEqual([[1, 3, 3]]);
    expect(free.persisted).toEqual([]);

    scope?.stop();
    const slots: number[][] = [];
    // Onto B's column: it shares it, in the free slot nearest the pointer (on B's centre line: a tie, left).
    const taken = mountShell(rows, { persistColumns: async (_id, c) => void slots.push([c.startCol, c.startSlot, c.endCol, c.endSlot]) });
    await dragSideways(taken, 1);
    expect(slots).toEqual([[1, -1, 1, -1]]);
  });

  test("after a sideways drop, until the save lands, the row is drawn in its new column (no swing back)", async () => {
    let finish: () => void = () => {};
    const s = mountShell([{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }], {
      persistColumns: () => new Promise<void>((resolve) => (finish = resolve)), // the save is still on its way
    });
    setSettingsReduceMotion(false);
    s.shell.startLoop();
    s.scroll.down(laneSpineX(0), y(330));
    s.scroll.move(laneSpineX(3), y(330));
    await s.scroll.up(laneSpineX(3), y(330));
    // With motion on, the column spring starts at the drop and must head for the new column: the
    // rail never swings outside the columns it moves between (the bug drew it 3 columns further out).
    const railXs = () =>
      s.log
        .filter((l) => l.startsWith("moveTo("))
        .map((l) => Number(l.slice(7).split(",")[0]))
        .filter((x) => x >= 100); // the grid's ticks start at 68 and 76
    for (let i = 0; i < 20; i++) {
      s.log.length = 0;
      s.shell.invalidate();
      runFrames(1);
      for (const x of railXs()) {
        expect(x).toBeGreaterThanOrEqual(laneSpineX(0) - 1);
        expect(x).toBeLessThanOrEqual(laneSpineX(3) + 1);
      }
    }
    finish();
  });

  test("a drop the soft join pulls onto a partner's end takes the partner's column (Q19)", async () => {
    // B ends at 300 in column 1. A is dropped into column 1 starting at 298: two minutes inside B,
    // so the preview overlaps B there; the soft join pulls A to 300, where column 1 is free.
    const s = mountShell([
      { id: 1, start: 400, end: 460, topic: "A", col: [0, 0] },
      { id: 2, start: 200, end: 300, topic: "B", col: [1, 1] },
    ]);
    s.scroll.down(laneSpineX(0), y(430));
    s.scroll.move(laneSpineX(1), y(328));
    await s.scroll.up(laneSpineX(1), y(328));
    runFrames(2);
    await flush();
    expect(s.persisted).toEqual([{ start: 300, end: 360 }]);
    expect(s.settledColumns).toEqual([{ startCol: 1, endCol: 1, startSlot: 0, endSlot: 0 }]);
  });

  test("a turned row shifts both stations alike (B4); a drop that also moves in time saves once", async () => {
    // Long enough for a straight start leg (the 45° turn across two columns takes 128 px, ~61 minutes here).
    const turned = mountShell([{ id: 1, start: 300, end: 500, topic: "A", col: [0, 2] }]);
    await dragSideways(turned, 1);
    expect(turned.columnSaves).toEqual([[1, 1, 3]]);

    scope?.stop();
    const both = mountShell([{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }]);
    await dragSideways(both, 2, 30);
    expect(both.columnSaves).toEqual([]);
    expect(both.persisted).toEqual([{ start: 330, end: 390 }]);
    expect(both.settledColumns).toEqual([{ startCol: 2, endCol: 2, startSlot: 0, endSlot: 0 }]);
  });

  describe("stations (V3.4 T65)", () => {
    const turns: (number | null | undefined)[] = [];

    test("a press picks the station; a body press the end; the selection clears it (Q2)", async () => {
      let selected: number | null = null;
      const s = mountShell([{ id: 1, start: 300, end: 420, topic: "A", col: [0, 0] }], {
        selectedId: () => selected,
        onSelect: (id) => (selected = id),
      });
      s.scroll.down(laneSpineX(0), y(300));
      await s.scroll.up(laneSpineX(0), y(300));
      expect(s.shell.selectedStation()).toEqual({ id: 1, station: "start" });
      s.scroll.down(laneSpineX(0), y(360));
      await s.scroll.up(laneSpineX(0), y(360));
      expect(s.shell.selectedStation()).toEqual({ id: 1, station: "end" });
      selected = null;
      expect(s.shell.selectedStation()).toBeNull();
    });

    test("a station dragged sideways takes the column there: the Line turns, its time and bend stay (Q4, Q6)", async () => {
      const s = mountShell([{ id: 1, start: 300, end: 420, topic: "A", col: [0, 0] }], {
        persistSettle: async (settled) => {
          s.persisted.push({ start: settled.commitStartAbs, end: settled.commitEndAbs });
          s.settledColumns.push(settled.columns);
          turns.push(settled.turnMin);
        },
      });
      await dragStation(s, [0, 300], [2, 300]);
      expect(s.persisted).toEqual([{ start: 300, end: 420 }]);
      expect(s.settledColumns).toEqual([{ startCol: 2, endCol: 0, startSlot: 0, endSlot: 0 }]);
      expect(turns).toEqual([undefined]); // the bend stays in the middle
    });

    test("a station dropped in a taken column shares it, in the free slot nearest the pointer (Q4; T69 Q40)", async () => {
      // B holds column 2's centre from 300 to 340, over the start's part (300 to the bend at 360).
      const s = mountShell([
        { id: 1, start: 300, end: 420, topic: "A", col: [0, 0] },
        { id: 2, start: 300, end: 340, topic: "B", col: [2, 2] },
      ]);
      await dragStation(s, [0, 300], [2, 300]);
      expect(s.settledColumns).toEqual([{ startCol: 2, endCol: 0, startSlot: -1, endSlot: 0 }]);
    });

    test("case 1: a Line dropped left of another lands left of it, right lands right (T69 Q37, Q40)", async () => {
      const rows = (): Row[] => [
        { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] },
        { id: 2, start: 300, end: 360, topic: "T", col: [2, 2] },
      ];
      for (const [dx, slot] of [[-8, -1], [8, 1]] as const) {
        scope?.stop();
        const saves: number[][] = [];
        const s = mountShell(rows(), { persistColumns: async (_id, c) => void saves.push([c.startCol, c.startSlot, c.endSlot]) });
        s.scroll.down(laneSpineX(0), y(330));
        s.scroll.move(laneSpineX(2) + dx, y(330));
        await s.scroll.up(laneSpineX(2) + dx, y(330));
        runFrames(2);
        await flush();
        expect(saves).toEqual([[2, slot, slot]]);
      }
    });

    test("a Line dragged left of column 0's centre line reaches its left slot: the drag goes to the axis edge (T65 Q92)", async () => {
      const saves: number[][] = [];
      const s = mountShell(
        [
          { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }, // the centre taken: the drop takes the slot nearest the pointer (V3.4 T75 Q2)
          { id: 2, start: 300, end: 360, topic: "T", col: [2, 2] },
        ],
        { persistColumns: async (_id, c) => void saves.push([c.startCol, c.startSlot]) },
      );
      s.scroll.down(laneSpineX(2), y(330));
      s.scroll.move(80, y(330)); // left of column 0's left slot (100.5), right of the axis (68)
      await s.scroll.up(80, y(330));
      runFrames(2);
      await flush();
      expect(saves).toEqual([[0, -1]]);
    });

    test("a start dragged to a junction joins the station in the slot nearest the pointer, and lands in it (T65 Q110)", async () => {
      for (const [slot, partner] of [[-1, 1], [1, 2]] as const) {
        scope?.stop();
        const joins: (number | undefined)[][] = [];
        const s = mountShell(
          [
            { id: 1, start: 300, end: 400, topic: "A", col: [0, 0], slot: [-1, -1] },
            { id: 2, start: 320, end: 400, topic: "B", col: [0, 0], slot: [1, 1] },
            { id: 3, start: 430, end: 470, topic: "C", col: [2, 2] },
          ],
          { selectedId: () => 3, persistSettle: async (d) => void joins.push([d.commitStartAbs, d.joinedTo, d.columns?.startCol, d.columns?.startSlot]) },
        );
        const x = laneSpineX(0) + slot * 9.5;
        s.scroll.down(laneSpineX(2), y(430));
        s.scroll.move(x, y(403));
        runFrames(1);
        await s.scroll.up(x, y(403));
        runFrames(2);
        await flush();
        expect(joins).toEqual([[400, partner, 0, slot]]);
      }
    });

    test("a style on screen: its moves held as one step, named by the style and count; a tidy screen moves nothing (T66 Q6, T67 Q17, Q22)", () => {
      const rows: Row[] = [
        { id: 1, start: 300, end: 420, topic: "A", col: [2, 2] },
        { id: 2, start: 320, end: 400, topic: "B", col: [3, 3] },
        { id: 3, start: 2000, end: 2100, topic: "Later", col: [5, 5] }, // off screen: pinned
      ];
      const held: { moves: number[][]; hint: unknown }[] = [];
      const s = mountShell(rows, {
        persistGroup: (moves, _owner, hint) => {
          held.push({ moves: moves.map((m) => [m.id, m.after.startCol, m.after.startSlot]), hint });
          for (const m of moves) Object.assign(rows.find((r) => r.id === m.id)!, { col: [m.after.startCol, m.after.endCol] });
        },
      });
      expect(s.shell.runStyle("pack")).toBe(2);
      expect(held).toEqual([{ moves: [[1, 0, 0], [2, 1, 0]], hint: { verb: "style", id: "pack", count: 2 } }]);
      expect(s.shell.runStyle("pack")).toBe(0); // tidy now: no step
      expect(s.shell.runStyle("dodge")).toBe(0); // nothing in another's way either
      expect(held).toHaveLength(1);
    });

    test.each([
      [0, 0.75],
      [2000, 0.25],
      [undefined, 0.5],
    ] as const)("the preview caption clears the clock and stays on its minute (Now %s)", (now, fraction) => {
      const s = mountShell([], now == null ? {} : { nowAbs: () => now });
      s.shell.setPreview("pack");
      const { labelMinute, from, to } = s.shell.stylePreview.value!;
      expect(labelMinute).toBeCloseTo(from + fraction * (to - from));
      s.scroll.el.scrollTop += 200;
      s.shell.startLoop();
      runFrames(1);
      expect(s.shell.stylePreview.value?.labelMinute).toBe(labelMinute);
    });

    test("the preview title shrinks to fit between the axis and the frame corners", () => {
      const s = mountShell([]);
      // The recording context measures the title at 72px. Leave 54px of usable width.
      Object.defineProperty(s.scroll.el, "clientWidth", { value: 68 + 12 + 54 });
      s.shell.setPreview("pack");
      s.shell.startLoop();
      runFrames(1);
      const title = s.log.findIndex(line => line.startsWith("fillText(Sort preview,"));
      expect(s.log[title - 1]).toContain("font=700 30px");
    });

    test("a preview shows the style's columns and writes nothing; a press only selects; a run ends it first (T67 Q23, Q31; CP-37)", async () => {
      const rows: Row[] = [
        { id: 1, start: 300, end: 420, topic: "A", col: [2, 2] },
        { id: 2, start: 320, end: 400, topic: "B", col: [3, 3] },
      ];
      const held: number[][] = [];
      const s = mountShell(rows, {
        persistGroup: (moves) => {
          held.push(moves.map((m) => m.id));
          for (const m of moves) Object.assign(rows.find((r) => r.id === m.id)!, { col: [m.after.startCol, m.after.endCol] });
        },
      });
      s.shell.setPreview("pack");
      expect(s.shell.stylePreview.value?.id).toBe("pack");
      expect([s.shell.displayedX(1)?.startX, s.shell.displayedX(2)?.startX]).toEqual([laneSpineX(0), laneSpineX(1)]);
      expect(held).toEqual([]);
      // The frame paints the watermark (the style's name under "Sort preview") and the corners (Q24, Q37).
      s.log.length = 0;
      s.shell.startLoop();
      runFrames(1);
      const text = s.log.filter((l) => l.startsWith("fillText("));
      expect(text.some((l) => l.includes("Sort preview")) && text.some((l) => l.includes("Straight pack"))).toBe(true);
      expect(s.log).toContain("lineWidth=3");
      // A press and a drag on A: it selects, nothing moves.
      s.scroll.down(laneSpineX(0), y(360));
      s.scroll.move(laneSpineX(4), y(380));
      await s.scroll.up(laneSpineX(4), y(380));
      expect(s.calls).toContain("select:1");
      expect([s.persisted, held]).toEqual([[], []]);
      expect(s.shell.menus.value).toBeNull();
      // Nothing to grab: over A's body the cursor stays the canvas's own (CHK-3); a double click does nothing (CHK-1).
      s.scroll.move(laneSpineX(0), y(360));
      expect((s.scroll.el as unknown as { style: { cursor: string } }).style.cursor).toBe("crosshair");
      const before = [...s.calls];
      s.scroll.dbl(laneSpineX(0), y(300));
      expect([s.calls, s.shell.menus.value]).toEqual([before, null]);
      // A press on empty canvas draws nothing: it is an empty press only.
      s.scroll.down(laneSpineX(5), y(600));
      s.scroll.move(laneSpineX(5), y(700));
      await s.scroll.up(laneSpineX(5), y(700));
      expect([s.calls[s.calls.length - 1], s.created]).toEqual(["empty", []]);
      // Ending it: back to the stored columns.
      s.shell.setPreview(null);
      expect(s.shell.displayedX(1)?.startX).toBe(laneSpineX(2));
      // Home's origin moving ends it: its minutes no longer compare (CHK-2).
      s.shell.setPreview("pack");
      s.shell.forgetRows();
      expect(s.shell.stylePreview.value).toBeNull();
      // A run during a preview ends it, then runs on the stored rows.
      s.shell.setPreview("pack");
      expect(s.shell.runStyle("pack")).toBe(2);
      expect([s.shell.stylePreview.value, held]).toEqual([null, [[1, 2]]]);
    });

    test("case 2: a start moved to the other side of a Line in its column; the Line bends across, under it (T69 Q37, Q42)", async () => {
      const s = mountShell([
        { id: 1, start: 300, end: 420, topic: "A", col: [0, 0], slot: [1, 1] },
        { id: 2, start: 280, end: 440, topic: "T", col: [0, 0] },
      ]);
      // A press on A's start ring, on T's Line too: the station wins (Q25).
      s.scroll.down(laneSpineX(0) + 9.5, y(300));
      s.scroll.move(laneSpineX(0) - 9, y(300));
      await s.scroll.up(laneSpineX(0) - 9, y(300));
      runFrames(2);
      await flush();
      expect(s.settledColumns).toEqual([{ startCol: 0, endCol: 0, startSlot: -1, endSlot: 1 }]);
    });

    test("a station dragged in its own column never joins a station in another (Q68, video 2)", async () => {
      const rows = [
        { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] as [number, number] },
        { id: 2, start: 420, end: 480, topic: "B", col: [3, 3] as [number, number] },
      ];
      const endDown = mountShell(rows);
      await dragStation(endDown, [0, 360], [0, 415]);
      expect(endDown.persisted).toEqual([{ start: 300, end: 415 }]);
      expect(endDown.settledColumns).toEqual([undefined]);

      scope?.stop();
      const startUp = mountShell(rows);
      await dragStation(startUp, [3, 420], [3, 365]);
      expect(startUp.persisted).toEqual([{ start: 365, end: 480 }]);
      expect(startUp.settledColumns).toEqual([undefined]);
    });

    test("a station dragged sideways into a column joins a station there and turns (Q68)", async () => {
      const joined: (number | undefined)[] = [];
      const s = mountShell(
        [
          { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] },
          { id: 2, start: 420, end: 480, topic: "B", col: [3, 3] },
        ],
        {
          persistSettle: async (settled) => {
            s.persisted.push({ start: settled.commitStartAbs, end: settled.commitEndAbs });
            s.settledColumns.push(settled.columns);
            joined.push(settled.joinedTo);
          },
        },
      );
      await dragStation(s, [0, 360], [3, 415]);
      expect(s.persisted).toEqual([{ start: 300, end: 420 }]);
      expect(s.settledColumns).toEqual([{ startCol: 0, endCol: 3, startSlot: 0, endSlot: 0 }]);
      expect(joined).toEqual([2]);
    });

    test("a plan member's station moves only sideways; its time stays (Q26)", async () => {
      const s = mountShell([{ id: 1, start: 300, end: 420, topic: "A", col: [0, 0], plan: true }], {
        commitSnap: (m, step) => planDragCommit(m, step),
      });
      await dragStation(s, [0, 420], [3, 450]);
      expect(s.persisted).toEqual([{ start: 300, end: 420 }]);
      expect(s.settledColumns).toEqual([{ startCol: 0, endCol: 3, startSlot: 0, endSlot: 0 }]);
    });
  });

  describe("station menus (V3.4 T65)", () => {
    beforeEach(() => vi.stubGlobal("document", { querySelector: () => null }));
    const key = (k: string, shiftKey = false) =>
      ({ key: k, shiftKey, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {} }) as unknown as KeyboardEvent;
    const line: Row = { id: 1, start: 300, end: 420, topic: "A", col: [0, 0] };
    /** A menu's Y as laid out: rounded to a tenth of a pixel. */
    const menuY = (minutes: number) => Math.round(y(minutes) * 10) / 10;
    const mount = (rows: Row[], patch: Partial<CanvasShellOptions<Row>> = {}) => {
      const s = mountShell(rows, { selectedId: () => 1, ...patch });
      s.shell.startLoop();
      runFrames(1);
      return s;
    };

    test("the selected Line shows both stations' menus where they are drawn (Q28)", () => {
      const s = mount([line]);
      expect(s.shell.menus.value).toEqual({
        id: 1,
        menus: [
          { station: "start", x: laneSpineX(0), y: menuY(300), left: ["up", "down"], right: ["autoTurn", "delete"], greyed: [], pressed: [] },
          { station: "end", x: laneSpineX(0), y: menuY(420), left: ["up", "down"], right: ["autoTurn", "delete"], greyed: [], pressed: [] },
        ],
        selected: "end",
      });
    });

    test("Auto: a short Line shows the selected station's menus alone; Home adds Now and play", () => {
      const s = mount([{ ...line, end: 310 }], { nowAbs: () => 2000, canPlay: () => true });
      expect(s.shell.menus.value?.menus).toEqual([
        { station: "end", x: laneSpineX(0), y: menuY(310), left: ["up", "down", "play", "now"], right: ["autoTurn", "delete"], greyed: [], pressed: [] },
      ]);
    });

    test("menus hide while a drag runs, and the label slides out only while they show (T64 Q21)", () => {
      const s = mount([line]);
      expect(s.shell.displayedX(1)?.labelX).toBe(32);
      s.scroll.down(laneSpineX(0), y(360));
      s.scroll.move(laneSpineX(0), y(380));
      runFrames(1);
      expect(s.shell.menus.value).toBeNull();
      expect(s.shell.displayedX(1)?.labelX).toBe(0);
    });

    test("▲ / ▼ hold one move of the station; a menu click selects its station (Q47)", () => {
      const s = mount([line]);
      s.shell.menuAct("start", "up", false);
      s.shell.menuAct("end", "down", true);
      expect(s.persisted).toEqual([
        { start: 299, end: 420 },
        { start: 300, end: 425 },
      ]);
      expect(s.shell.selectedStation()).toEqual({ id: 1, station: "end" });
    });

    test("a start pushed onto its end merges the Line into a Dot (Q19)", () => {
      const s = mount([{ ...line, end: 301 }]);
      s.shell.menuAct("start", "down", false);
      expect(s.persisted).toEqual([{ start: 301, end: 301 }]);
    });

    test("keys: ↑ / ↓ move the selected station, Shift 5; Tab switches start and end (Q21)", () => {
      const s = mount([line]);
      s.shell.onStationKey(key("ArrowDown", true)); // a body selection: the end
      s.shell.onStationKey(key("Tab"));
      s.shell.onStationKey(key("ArrowUp"));
      expect(s.persisted).toEqual([
        { start: 300, end: 425 },
        { start: 299, end: 420 },
      ]);
    });

    test("a plan member: no left column, and the keys move nothing (Q26, Q53)", () => {
      const s = mount([{ ...line, plan: true }]);
      s.shell.onStationKey(key("ArrowUp"));
      expect(s.persisted).toEqual([]);
      expect(s.shell.menus.value?.menus.map((m) => m.left)).toEqual([[], []]);
    });

    test("Now: the station to now; a running Doing's start a minute before now, never merging (Q13, Q19)", () => {
      const s = mount([line], { nowAbs: () => 500.6 });
      s.shell.menuAct("start", "now", false); // past the end: a Dot at now, in the end's column
      expect(s.persisted).toEqual([{ start: 500, end: 500 }]);

      scope.stop();
      const running = mount([line], {
        nowAbs: () => 400.4,
        storedSpan: () => ({ startAbs: 300, endAbs: 400, keepDoing: true, inPlan: false, startCol: 0, endCol: 0, startSlot: 0, endSlot: 0, turnMin: null }),
      });
      expect(running.shell.menus.value?.menus.map((m) => m.left)).toEqual([["up", "down", "now"], ["pause"]]);
      running.shell.menuAct("start", "now", false);
      expect(running.persisted).toEqual([{ start: 399, end: 400 }]);
    });

    test("the ongoing station offers focus and releases it without moving the activity", () => {
      const picked: number[] = [];
      for (const action of ["focus", "release"] as const) {
        const s = mount([line], { nowAbs: () => 350, focusAction: () => action, onFocus: id => picked.push(id) });
        expect(s.shell.menus.value?.menus[0].right).toContain(action);
        s.shell.menuAct("start", action, false);
        expect(s.persisted).toEqual([]);
      }
      expect(picked).toEqual([1, 1]);
    });

    test("play and pause go to the canvas; Spread turns a Dot into a 10-minute Line and selects its new station", () => {
      const doing: string[] = [];
      const s = mount([{ ...line, end: 300 }], { nowAbs: () => 2000, canPlay: () => true, onDoing: (id, a) => doing.push(`${a}:${id}`) });
      expect(s.shell.menus.value?.menus).toEqual([
        { station: "dot", x: laneSpineX(0), y: menuY(300), left: ["up", "down", "play", "now"], right: ["spread-up", "spread-down", "delete"], greyed: [], pressed: [] },
      ]);
      s.shell.menuAct("dot", "play", false);
      s.shell.menuAct("dot", "spread-up", false);
      s.shell.menuAct("dot", "spread-down", false);
      expect(doing).toEqual(["play:1"]);
      expect(s.persisted).toEqual([
        { start: 290, end: 300 },
        { start: 300, end: 310 },
      ]);
    });

    test("Straighten (T66 Q18): a turned Line's stations show it; one held move into the start's column, named a Straighten", () => {
      const settled: DropCommit[] = [];
      const s = mount([{ ...line, col: [0, 2] }], { persistSettle: async (d) => void settled.push(d) });
      expect(s.shell.menus.value?.menus.map((m) => m.right)).toEqual([["straighten", "autoTurn", "delete"], ["straighten", "autoTurn", "delete"]]);
      s.shell.menuAct("end", "straighten", false);
      expect(settled).toEqual([
        {
          id: 1,
          menuVerb: "straighten",
          commitStartAbs: 300,
          commitEndAbs: 420,
          originStartAbs: 300,
          originEndAbs: 420,
          columns: { startCol: 0, endCol: 0, startSlot: 0, endSlot: 0 },
        },
      ]);
    });

    test("Auto turn (T67 Q6, Q21): the Line placed by the Curve button's style, one held move; a running Doing's end moves column too (V3.4 T74 Q16); nothing to change, no step", () => {
      const settled: DropCommit[] = [];
      const s = mount([{ ...line, col: [3, 3] }], { persistSettle: async (d) => void settled.push(d) });
      s.shell.menuAct("start", "autoTurn", false); // Compact metro: both stations leftmost free
      expect(settled.map((d) => [d.menuVerb, d.columns])).toEqual([["autoTurn", { startCol: 0, endCol: 0, startSlot: 0, endSlot: 0 }]]);

      scope.stop();
      const done: DropCommit[] = [];
      const running = mount([{ ...line, col: [3, 3] }], {
        nowAbs: () => 420.4,
        storedSpan: () => ({ startAbs: 300, endAbs: 420, keepDoing: true, inPlan: false, startCol: 3, endCol: 3, startSlot: 0, endSlot: 0, turnMin: null }),
        persistSettle: async (d) => void done.push(d),
      });
      running.shell.menuAct("start", "autoTurn", false);
      expect(done.map((d) => d.columns)).toEqual([{ startCol: 0, endCol: 0, startSlot: 0, endSlot: 0 }]); // the end at now moves column too (T74 Q16; was kept)

      scope.stop();
      const none: DropCommit[] = [];
      const tidy = mount([{ ...line, col: [0, 0] }], { persistSettle: async (d) => void none.push(d) });
      tidy.shell.menuAct("end", "autoTurn", false);
      expect(none).toEqual([]);
    });

    test("a station off screen hides its menus; keys with Ctrl, or Tab on a Dot, are not the canvas's", () => {
      const s = mount([{ ...line, end: 600 }]); // the end, at y(600), is below the 1000px view
      expect(s.shell.menus.value?.menus.map((m) => m.station)).toEqual(["start"]);
      s.shell.onStationKey({ ...key("ArrowUp"), ctrlKey: true } as KeyboardEvent);
      s.shell.onStationKey(key("Enter"));
      expect(s.persisted).toEqual([]);

      scope.stop();
      const dot = mount([{ ...line, end: 300 }]);
      dot.shell.onStationKey(key("Tab"));
      expect(dot.shell.selectedStation()).toEqual({ id: 1, station: "dot" });
    });

    test("a station's delete opening selects that station (V3.4 T70 Q9)", () => {
      const s = mount([line]);
      expect(s.shell.menus.value?.selected).toBe("end");
      s.shell.menuPick("start");
      runFrames(1);
      expect(s.shell.selectedStation()).toEqual({ id: 1, station: "start" });
      expect(s.shell.menus.value?.selected).toBe("start");
    });

    describe("the join picker (Q94–Q106, CP-32)", () => {
      // A ends at 360 in column 0; B starts at 400 in column 1.
      const two = (): Row[] => [
        { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] },
        { id: 2, start: 400, end: 500, topic: "B", col: [1, 1] },
      ];
      const mountTwo = (selected: number) => {
        const joins: number[][] = [];
        const s = mount(two(), {
          selectedId: () => selected,
          persistSettle: async (d) => void joins.push([d.id, d.commitStartAbs, d.commitEndAbs, d.joinedTo ?? -1, d.columns?.startCol ?? -1]),
        });
        return { ...s, joins };
      };
      const click = async (s: ReturnType<typeof mount>, x: number, yy: number) => {
        s.scroll.down(x, yy);
        await s.scroll.up(x, yy);
        await flush();
        runFrames(1);
      };
      const rightOf = (s: ReturnType<typeof mount>, station: string) => s.shell.menus.value?.menus.find((m) => m.station === station)?.right;
      /** Whether this frame paints the picker's ghosts (grey strokes; reduce motion: no fade). */
      const ghostsShow = (s: ReturnType<typeof mount>) => {
        s.log.length = 0;
        s.shell.invalidate();
        runFrames(1);
        return s.log.includes("strokeStyle=#6b675e");
      };

      test("a click on a start opens it; a press on a ghost opens the bubble; the tick joins, one held move (Q32, Q95, Q98, Q105)", async () => {
        const s = mountTwo(2);
        await click(s, laneSpineX(1), y(400));
        expect(rightOf(s, "start")).toEqual(["autoTurn", "delete"]); // its right column stays, as the left (T70 Q18)
        expect(s.log).toContain("lineWidth=10"); // the chain ghost
        const path = ghostPath({ x: laneSpineX(1), y: y(400) }, { x: laneSpineX(0), y: y(360) });
        const len = path.slice(1).reduce((n, p, i) => n + Math.hypot(p.x - path[i].x, p.y - path[i].y), 0);
        const near = stretchOf(path, 0, len - 10);
        const at = near[near.length - 1];
        s.scroll.move(at.x, at.y); // hover
        s.scroll.down(at.x, at.y);
        expect(s.shell.joinBubble.value).toEqual({ x: expect.any(Number), y: expect.any(Number), amount: "−40 min" }); // "Confirm join" and how far (V3.4 T76 Q7)
        s.shell.joinTick();
        expect(s.joins).toEqual([[2, 360, 500, 1, 0]]); // onto A's end, in its column: a Join step
        expect(s.shell.joinBubble.value).toBeNull();
      });

      test("a junction is one offer: its outline after the join and a Grey dot in the slot it lands in (V3.4 T76 Q5, Q6)", async () => {
        // C starts at 360 in column 0 where A ends: a junction, its centre C's; B comes from the right, so it lands in the right slot.
        const s = mount([...two(), { id: 3, start: 360, end: 420, topic: "C", col: [0, 0] }], { selectedId: () => 2 });
        await click(s, laneSpineX(1), y(400));
        expect(ghostsShow(s)).toBe(true);
        const dot = `arc(${stationX(0, 1)},`;
        expect(s.log.some((l) => l.startsWith(dot) && l.includes(",3.5,0,"))).toBe(true);
      });

      test("the ghosts lie under every Line and station: painted before the first Line (V3.4 T76 Q1)", async () => {
        const s = mountTwo(2);
        await click(s, laneSpineX(1), y(400));
        expect(ghostsShow(s)).toBe(true);
        const ghost = s.log.indexOf("strokeStyle=#6b675e");
        const firstLine = s.log.indexOf("lineWidth=10");
        expect(ghost).toBeGreaterThanOrEqual(0);
        expect(ghost).toBeLessThan(firstLine);
      });

      test("an end opens it on a click; Esc closes it first; a drag closes it (Q48, Q98)", async () => {
        const s = mountTwo(1);
        await click(s, laneSpineX(0), y(360));
        expect(ghostsShow(s)).toBe(true);
        expect(rightOf(s, "end")).toEqual(["autoTurn", "delete"]);
        const stop = vi.fn();
        s.shell.onStationKey({ ...key("Escape"), stopPropagation: stop } as unknown as KeyboardEvent);
        runFrames(1);
        expect(stop).toHaveBeenCalled();
        expect(ghostsShow(s)).toBe(false);

        await click(s, laneSpineX(0), y(360));
        expect(ghostsShow(s)).toBe(true);
        s.scroll.down(laneSpineX(0), y(330));
        s.scroll.move(laneSpineX(0), y(320));
        runFrames(1);
        await s.scroll.up(laneSpineX(0), y(320));
        await flush();
        runFrames(2);
        expect(ghostsShow(s)).toBe(false);
        expect(s.shell.joinBubble.value).toBeNull();
      });

      test("a press on the open picker's own station keeps it open; the click there doesn't close and reopen it (T70 Q18)", async () => {
        const s = mountTwo(1);
        await click(s, laneSpineX(0), y(360));
        expect(ghostsShow(s)).toBe(true);
        s.scroll.down(laneSpineX(0), y(360));
        expect(ghostsShow(s)).toBe(true); // still open while pressed: no flicker
        await s.scroll.up(laneSpineX(0), y(360));
        await flush();
        expect(ghostsShow(s)).toBe(true);
        expect(rightOf(s, "end")).toEqual(["autoTurn", "delete"]);
      });

      test("with the picker open, a press on the clicked station drags it: no bubble (developer image 9)", async () => {
        const s = mountTwo(2);
        await click(s, laneSpineX(1), y(400));
        s.scroll.down(laneSpineX(1), y(400));
        expect(s.shell.joinBubble.value).toBeNull();
        s.scroll.move(laneSpineX(1), y(390));
        runFrames(1);
        await s.scroll.up(laneSpineX(1), y(390));
        runFrames(2);
        await flush();
        expect(s.joins).toEqual([[2, 390, 500, -1, -1]]); // a plain station drop
      });

      test("a station with nothing to join opens nothing", async () => {
        const s = mount([{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }]);
        await click(s, laneSpineX(0), y(300));
        expect(rightOf(s, "start")).toEqual(["autoTurn", "delete"]);
      });
    });

    describe("junction mode (Q27a–Q65, CP-31)", () => {
      // A ends where B starts, in column 0: a junction at 420.
      const pair = (bEnd = 540): Row[] => [
        { id: 1, start: 300, end: 420, topic: "A", col: [0, 0] },
        { id: 2, start: 420, end: bEnd, topic: "B", col: [0, 0] },
      ];
      /** Mounts the pair; a junction move lands in the rows, as the store's hold would. */
      const mountPair = (rows: Row[], patch: Partial<CanvasShellOptions<Row>> = {}) => {
        const groups: { moves: number[][]; owner: string }[] = [];
        const cols: number[][][] = [];
        const s = mount(rows, {
          persistGroup: (moves, owner) => {
            groups.push({ moves: moves.map((m) => [m.id, m.after.startAbs, m.after.endAbs]), owner: `${owner.id}:${owner.station}` });
            cols.push(moves.map((m) => [m.id, m.after.startCol, m.after.endCol]));
            for (const m of moves) {
              const at = { start: m.after.startAbs, end: m.after.endAbs, col: [m.after.startCol, m.after.endCol] as [number, number] };
              Object.assign(rows.find((r) => r.id === m.id)!, at);
            }
          },
          ...patch,
        });
        return { ...s, groups, cols };
      };
      const endMenu = (s: ReturnType<typeof mount>) => s.shell.menus.value?.menus.find((m) => m.station === "end");

      test("a junction station shows the toggle last; on, it is pressed, play and Spread grey, and a second Red ring marks the junction (Q36)", () => {
        const s = mountPair(pair(), { nowAbs: () => 2000, canPlay: () => true });
        expect(endMenu(s)).toMatchObject({ left: ["up", "down", "play", "now", "junction"], greyed: [], pressed: [] });
        s.shell.menuAct("end", "junction", false);
        runFrames(1);
        expect(endMenu(s)).toMatchObject({ greyed: ["play", "autoTurn", "delete"], pressed: ["junction"] });
        expect(s.log.some((l) => l.startsWith(`arc(${laneSpineX(0)},875,14.75,`))).toBe(true);
      });

      test("with the mode on, ▲ / ▼ and the keys move the whole junction, each a held step of the selected row (Q35, CP-31)", () => {
        const s = mountPair(pair());
        s.shell.menuAct("end", "junction", false);
        s.shell.menuAct("end", "up", false);
        s.shell.onStationKey(key("ArrowDown", true));
        expect(s.groups).toEqual([
          { moves: [[1, 300, 419], [2, 419, 540]], owner: "1:end" },
          { moves: [[1, 300, 424], [2, 424, 540]], owner: "1:end" },
        ]);
        expect(s.persisted).toEqual([]); // never a one-row move
        runFrames(1);
        expect(endMenu(s)?.pressed).toEqual(["junction"]); // the mode follows the junction
      });

      test("a move stops 5 minutes before a Line would be shorter than 5 minutes; nothing merges (Q40)", () => {
        const s = mountPair(pair(426));
        s.shell.menuAct("end", "junction", false);
        s.shell.menuAct("end", "down", true); // 5 asked, 1 allowed: B keeps 5 minutes
        s.shell.menuAct("end", "down", false);
        expect(s.groups.map((g) => g.moves)).toEqual([[[1, 300, 421], [2, 421, 426]]]);
      });

      test("Now moves the junction to now; a press on the partner's body picks its junction station and keeps the mode (Q35, Q59)", async () => {
        const sel = ref(1);
        const rows = pair();
        const s = mountPair(rows, { nowAbs: () => 400.5, selectedId: () => sel.value, onSelect: (id) => (sel.value = id) });
        s.shell.menuAct("end", "junction", false);
        s.shell.menuAct("end", "now", false);
        expect(s.groups.map((g) => g.moves)).toEqual([[[1, 300, 400], [2, 400, 540]]]);
        s.scroll.down(laneSpineX(0), y(480));
        await s.scroll.up(laneSpineX(0), y(480));
        await flush();
        runFrames(1);
        expect(s.shell.selectedStation()).toEqual({ id: 2, station: "start" });
        expect(s.shell.menus.value?.menus.find((m) => m.station === "start")?.pressed).toEqual(["junction"]);
      });

      /** A drag from one point to another, released, with the frames and saves it takes. */
      const drag = async (s: ReturnType<typeof mount>, from: [number, number], to: [number, number]) => {
        s.scroll.down(...from);
        s.scroll.move(...to);
        runFrames(1);
        await s.scroll.up(...to);
        runFrames(2);
        await flush();
      };

      test("dragging the junction's ring is a hinge: the point moves, one Line grows, the other shrinks, both turn on a column change (Q39, Q85)", async () => {
        const s = mountPair(pair());
        s.shell.menuAct("end", "junction", false);
        await drag(s, [laneSpineX(0), y(420)], [laneSpineX(0), y(450)]);
        expect(s.groups).toEqual([{ moves: [[1, 300, 450], [2, 450, 540]], owner: "1:end" }]);
        expect(s.persisted).toEqual([]); // no one-row drop, no soft join (Q62)
        await drag(s, [laneSpineX(0), y(450)], [laneSpineX(1), y(450)]);
        expect(s.cols[1]).toEqual([[1, 0, 1], [2, 1, 0]]);
        runFrames(1);
        expect(endMenu(s)?.pressed).toEqual(["junction"]); // the mode follows the junction
      });

      test("while the ring is held, every member follows the pointer, the partner's station beside the dragged one (Q39)", () => {
        const s = mountPair(pair());
        s.shell.menuAct("end", "junction", false);
        s.scroll.down(laneSpineX(0), y(420));
        s.scroll.move(laneSpineX(1), y(450));
        runFrames(1);
        expect([s.shell.movingSpan(1), s.shell.movingSpan(2)]).toEqual([
          { startAbs: 300, endAbs: 450 },
          { startAbs: 450, endAbs: 540 },
        ]);
        expect(s.shell.displayedX(2)?.startX).toBe(s.shell.displayedX(1)?.endX); // one slot: the same place
      });

      test("with Home's selection catching up late, a drag on another member's dot still moves the whole junction (developer video 10)", async () => {
        // Home selects a moment after the press: here, never. The mode must not hang on the selection.
        const rows: Row[] = [
          { id: 1, start: 300, end: 420, topic: "A", col: [0, 0], slot: [-1, -1] },
          { id: 2, start: 330, end: 420, topic: "B", col: [0, 0], slot: [1, 1] },
          { id: 3, start: 420, end: 500, topic: "C", col: [0, 0] },
          { id: 4, start: 200, end: 260, topic: "D", col: [3, 3] },
        ];
        const s = mountPair(rows, { selectedId: () => 3, onSelect: () => {} });
        s.shell.menuAct("start", "junction", false);
        await drag(s, [laneSpineX(0) - 9.5, y(420)], [laneSpineX(0) - 9.5, y(440)]); // A's end, the left dot
        expect(s.groups).toEqual([{ moves: [[1, 300, 440], [2, 330, 440], [3, 440, 500]], owner: "1:end" }]);
        await drag(s, [laneSpineX(0) + 9.5, y(440)], [laneSpineX(0) + 9.5, y(430)]); // B's end, the right dot: still on
        expect(s.groups[1].moves).toEqual([[1, 300, 430], [2, 330, 430], [3, 430, 500]]);
        s.scroll.down(laneSpineX(3), y(230)); // a press on another activity ends it
        await s.scroll.up(laneSpineX(3), y(230));
        await flush();
        runFrames(1);
        expect(s.shell.menus.value?.menus.find((m) => m.station === "start")?.pressed ?? []).toEqual([]);
      });

      test("the mode ends when the selection moves to a non-member or to none, and stays for a member (Q37)", async () => {
        const sel = ref<number | null>(1);
        const rows = [...pair(), { id: 9, start: 100, end: 160, topic: "Z", col: [3, 3] as [number, number] }];
        const s = mountPair(rows, { selectedId: () => sel.value, onSelect: (id) => (sel.value = id) });
        const on = () => {
          runFrames(1);
          return (s.shell.menus.value?.menus ?? []).some((m) => m.pressed.includes("junction"));
        };
        s.shell.menuAct("end", "junction", false);
        sel.value = 2; // the partner (by the editor, say)
        await flush();
        expect(on()).toBe(true);
        sel.value = 9;
        await flush();
        sel.value = 1;
        await flush();
        expect(on()).toBe(false);
        s.shell.menuAct("end", "junction", false);
        sel.value = null;
        await flush();
        sel.value = 1;
        await flush();
        expect(on()).toBe(false);
      });

      test("a hinge stops 5 minutes before a Line would be shorter (Q40)", async () => {
        const s = mountPair(pair(440));
        s.shell.menuAct("end", "junction", false);
        await drag(s, [laneSpineX(0), y(420)], [laneSpineX(0), y(500)]);
        expect(s.groups.map((g) => g.moves)).toEqual([[[1, 300, 435], [2, 435, 440]]]);
      });

      test("a member's body carries every member whole, by one shift and one column, still joined (Q38, Q59, Q86)", async () => {
        const sel = ref(1);
        const rows = pair().map((r) => ({ ...r, start: r.start - 200, end: r.end - 200 })); // inside the view: no edge scroll
        const s = mountPair(rows, { selectedId: () => sel.value, onSelect: (id) => (sel.value = id) });
        s.shell.menuAct("end", "junction", false);
        await drag(s, [laneSpineX(0), y(280)], [laneSpineX(1), y(310.4)]); // a drop snaps to the minute
        expect(s.groups).toEqual([{ moves: [[1, 130, 250], [2, 250, 370]], owner: "2:start" }]);
        expect(s.cols).toEqual([[[1, 1, 1], [2, 1, 1]]]);
      });

      test("Esc turns the mode off, keeps the selection and stops there (Q48); Tab to the other station ends it (Q37)", async () => {
        const s = mountPair(pair());
        s.shell.menuAct("end", "junction", false);
        const stop = vi.fn();
        s.shell.onStationKey({ ...key("Escape"), stopPropagation: stop } as unknown as KeyboardEvent);
        runFrames(1);
        expect(stop).toHaveBeenCalled();
        expect(endMenu(s)?.pressed).toEqual([]);
        expect(s.shell.selectedStation()).toEqual({ id: 1, station: "end" });

        s.shell.menuAct("end", "junction", false);
        s.shell.onStationKey(key("Tab"));
        await flush();
        s.shell.onStationKey(key("Tab"));
        await flush();
        runFrames(1);
        expect(endMenu(s)?.pressed).toEqual([]);
        s.shell.menuAct("end", "up", false); // off: the end alone, pulling the junction apart
        expect(s.persisted).toEqual([{ start: 300, end: 419 }]);
      });

      test("a double click on the junction toggles the mode; a plan member greys the toggle and it stays off (Q41, Q65)", () => {
        const s = mountPair(pair());
        s.scroll.dbl(laneSpineX(0), y(420));
        runFrames(1);
        expect(endMenu(s)?.pressed).toEqual(["junction"]);
        s.scroll.dbl(laneSpineX(0), y(420));
        runFrames(1);
        expect(endMenu(s)?.pressed).toEqual([]);

        scope.stop();
        const locked = mountPair(pair().map((r) => (r.id === 2 ? { ...r, plan: true } : r)));
        expect(endMenu(locked)?.greyed).toEqual(["junction"]);
        locked.shell.menuAct("end", "junction", false);
        locked.scroll.dbl(laneSpineX(0), y(420));
        runFrames(1);
        expect(endMenu(locked)?.pressed).toEqual([]);
      });
    });
  });

  describe("the motion core in the shell (V3.4 T62 A13)", () => {
    let clock = 1000;
    beforeEach(() => {
      clock = 1000;
      vi.spyOn(performance, "now").mockImplementation(() => clock);
      setSettingsReduceMotion(false);
    });
    /** One 16 ms frame: the motion loop steps, then the canvas paints. */
    const frame = (s: ReturnType<typeof mountShell>) => {
      clock += 16;
      s.log.length = 0;
      s.shell.invalidate();
      runFrames(1);
    };
    /** X of the rails painted this frame (the grid's ticks sit at 68 and 76). */
    const railXs = (s: ReturnType<typeof mountShell>) =>
      s.log
        .filter((l) => l.startsWith("moveTo("))
        .map((l) => Number(l.slice(7).split(",")[0]))
        .filter((v) => v >= 100);

    test("hovering a Line opens its label with its duration on its spring, and leaving closes it (T69 Q58)", () => {
      const s = mountShell([{ id: 1, start: 300, end: 420, topic: "Run", col: [0, 0] }]);
      s.shell.startLoop();
      frame(s);
      s.scroll.move(laneSpineX(0), y(380)); // a hover: no press
      for (let i = 0; i < 30; i++) frame(s);
      expect(s.log.some((l) => l.startsWith("fillText(2 Hr."))).toBe(true);
      s.scroll.move(laneSpineX(4), y(800)); // away
      for (let i = 0; i < 30; i++) frame(s);
      expect(s.log.some((l) => l.startsWith("fillText(2 Hr."))).toBe(false);
    });

    test("the join picker's ghosts draw out one after another, nearest first, and fade out in 160 ms when it closes (T65 Q97)", async () => {
      vi.stubGlobal("document", { querySelector: () => null });
      const s = mountShell(
        [
          { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] },
          { id: 2, start: 250, end: 330, topic: "C", col: [2, 2] },
          { id: 3, start: 400, end: 500, topic: "B", col: [1, 1] },
        ],
        { selectedId: () => 3 },
      );
      s.shell.startLoop();
      frame(s);
      s.scroll.down(laneSpineX(1), y(400));
      await s.scroll.up(laneSpineX(1), y(400));
      await flush();
      // A chain ghost drawn out waits with a Grey ring where it would join (radius 6.25).
      const rings = () => s.log.filter((l) => /^arc\([^,]+,[^,]+,6\.25,/.test(l)).length;
      const seen: number[] = [];
      for (let i = 0; i < 50; i++) {
        frame(s);
        seen.push(rings());
      }
      expect(seen[0]).toBe(0); // drawing out
      expect(seen).toContain(1); // the nearest first...
      expect(seen[seen.length - 1]).toBe(2); // ...then the next, 60 ms behind
      for (let i = 0; i < 60; i++) frame(s); // the thin ghosts settle to their 40px, and everything rests (Q108)
      // Hovered, a darker stroke (40%) grows along the nearest ghost from the clicked station.
      const ghost = ghostPath({ x: laneSpineX(1), y: y(400) }, { x: laneSpineX(0), y: y(360) });
      const tip = ghost[ghost.length - 2];
      s.scroll.move(tip.x, tip.y);
      const grown = () => s.log.filter((l) => l === "globalAlpha=0.4").length;
      frame(s);
      for (let i = 0; i < 30; i++) frame(s);
      expect(grown()).toBe(1);
      s.shell.joinTick(); // no ghost pressed: nothing joins
      expect(s.persisted).toEqual([]);
      s.shell.onStationKey({ key: "Escape", preventDefault() {}, stopPropagation() {} } as unknown as KeyboardEvent);
      frame(s);
      expect(rings()).toBe(2); // fading
      for (let i = 0; i < 12; i++) frame(s);
      expect(rings()).toBe(0);
    });

    test("a time edit grows on the change spring, slow–fast–slow, and comes to rest", () => {
      const row: Row = { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] };
      const s = mountShell([row]);
      s.shell.startLoop();
      frame(s);
      row.end = 420; // the editor moved the end
      s.shell.syncRows();
      const ends: number[] = [];
      for (let i = 0; i < 80; i++) {
        // visually there by ~0.5 s; the spring's invisible tail rests by ~1.2 s
        frame(s);
        ends.push(s.shell.movingSpan(1)?.endAbs ?? row.end);
      }
      const steps = ends.slice(1).map((e, i) => e - ends[i]);
      expect(ends[0]).toBeLessThan(365); // starts slowly from where it was
      expect(steps.indexOf(Math.max(...steps))).toBeGreaterThan(1); // speeds up…
      expect(ends[ends.length - 1]).toBeCloseTo(420, 0); // …and arrives
      expect(s.shell.movingSpan(1)).toBeNull(); // at rest on its stored span
    });

    test("pressed beside the rail, the Line glides under the pointer instead of snapping (G1, G2)", () => {
      const s = mountShell([{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }]);
      s.shell.startLoop();
      frame(s);
      s.scroll.down(laneSpineX(0) + 15, y(330));
      s.scroll.move(laneSpineX(0) + 16, y(330)); // the drag begins: its target is the pointer
      const xs: number[] = [];
      for (let i = 0; i < 12; i++) {
        frame(s);
        xs.push(s.shell.displayedX(1)?.startX ?? 0);
      }
      expect(xs[0]).toBeLessThan(laneSpineX(0) + 8); // not a snap…
      expect(xs[xs.length - 1]).toBeCloseTo(laneSpineX(0) + 16, 0); // …a glide onto the pointer
      for (let i = 1; i < xs.length; i++) expect(xs[i]).toBeGreaterThanOrEqual(xs[i - 1] - 0.01);
    });

    test("a drop hands over from follow to settle without a jump, and the saved row doesn't replay", async () => {
      const row: Row = { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] };
      const s = mountShell([row], {
        persistColumns: async (_id, c) => {
          row.col = [c.startCol, c.endCol]; // the store mirrors the save
          row.slot = [c.startSlot, c.endSlot];
        },
      });
      s.shell.startLoop();
      frame(s);
      s.scroll.down(laneSpineX(0), y(330));
      s.scroll.move(laneSpineX(2) + 10, y(330));
      for (let i = 0; i < 15; i++) frame(s);
      const before = s.shell.displayedX(1)?.startX ?? 0;
      await s.scroll.up(laneSpineX(2) + 10, y(330));
      frame(s);
      const after = s.shell.displayedX(1)?.startX ?? 0;
      expect(Math.abs(after - before)).toBeLessThan(6); // no seam at the hand-over
      await flush();
      s.shell.syncRows(); // the store caught up
      for (let i = 0; i < 40; i++) frame(s);
      expect(s.shell.displayedX(1)?.startX).toBeCloseTo(laneSpineX(2), 0);
      expect(s.shell.movingIds()).toEqual([]);
      expect(row.col).toEqual([2, 2]);
    });

    test("every reader sees the core's value mid-glide: the rail is painted, and hit, where it is shown (A13.3)", async () => {
      const row: Row = { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] };
      const s = mountShell([row], { persistColumns: () => new Promise<void>(() => {}) }); // the save still on its way
      s.shell.startLoop();
      frame(s);
      s.scroll.down(laneSpineX(0), y(330));
      s.scroll.move(laneSpineX(3), y(330));
      for (let i = 0; i < 15; i++) frame(s);
      await s.scroll.up(laneSpineX(3), y(330));
      for (let i = 0; i < 3; i++) {
        const shown = s.shell.displayedX(1)?.startX ?? 0; // a frame paints, then the motion steps
        frame(s);
        expect(railXs(s)).toContain(Math.round(shown * 100) / 100);
      }
    });

    test("a moved origin starts every row afresh: a row gliding to a new column is there at once", () => {
      const row: Row = { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] };
      const s = mountShell([row]);
      s.shell.startLoop();
      frame(s);
      row.col = [2, 2]; // changed elsewhere (an undo): it glides (V3.4 T73 C5: a draw no longer slides)
      s.shell.syncRows();
      for (let i = 0; i < 4; i++) frame(s);
      const mid = s.shell.displayedX(1)?.startX ?? 0;
      expect(mid).toBeGreaterThan(laneSpineX(0));
      expect(mid).toBeLessThan(laneSpineX(2));
      s.shell.forgetRows(); // Home's origin moved
      expect(s.shell.displayedX(1)?.startX).toBe(laneSpineX(2)); // at its target, no motion
      expect(s.shell.movingIds()).toEqual([]);
    });

    test("reduced motion: the dragged Line is exactly under the pointer, and a drop lands at once", async () => {
      setSettingsReduceMotion(true);
      const row: Row = { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] };
      const s = mountShell([row], {
        persistColumns: async (_id, c) => {
          row.col = [c.startCol, c.endCol];
          row.slot = [c.startSlot, c.endSlot];
        },
      });
      s.shell.startLoop();
      frame(s);
      s.scroll.down(laneSpineX(0) + 15, y(330));
      s.scroll.move(laneSpineX(1) + 15, y(330));
      frame(s);
      expect(s.shell.displayedX(1)?.startX).toBe(laneSpineX(1) + 15);
      await s.scroll.up(laneSpineX(1) + 15, y(330));
      frame(s);
      expect(s.shell.displayedX(1)?.startX).toBe(laneSpineX(1));
    });

    test("a held station follows the pointer freely; the other stays put; the columns wait for the drop (T65)", async () => {
      const s = mountShell([{ id: 1, start: 300, end: 420, topic: "A", col: [0, 0] }]);
      const rest = () => {
        for (let i = 0; i < 30; i++) frame(s); // the follow spring comes to rest (~120 ms)
        const d = s.shell.displayedX(1);
        return d && { startX: Math.round(d.startX), endX: Math.round(d.endX) };
      };
      s.shell.startLoop();
      frame(s);
      s.scroll.down(laneSpineX(0), y(420));
      s.scroll.move(laneSpineX(0) + 12, y(420)); // still in its own column: no pull to the column's centre
      expect(rest()).toEqual({ startX: laneSpineX(0), endX: laneSpineX(0) + 12 });
      s.scroll.move(laneSpineX(1) + 9, y(420)); // into the next column: the start does not follow, nor jump
      expect(rest()).toEqual({ startX: laneSpineX(0), endX: laneSpineX(1) + 9 });
      await s.scroll.up(laneSpineX(1) + 9, y(420));
      expect(s.settledColumns).toEqual([{ startCol: 0, endCol: 1, startSlot: 0, endSlot: 0 }]);
    });

    test("a station dragged only in time stays on its spine", () => {
      const s = mountShell([{ id: 1, start: 300, end: 420, topic: "A", col: [0, 0] }]);
      s.shell.startLoop();
      frame(s);
      s.scroll.down(laneSpineX(0) + 4, y(420));
      s.scroll.move(laneSpineX(0) + 4, y(440));
      for (let i = 0; i < 30; i++) frame(s);
      expect(s.shell.displayedX(1)).toMatchObject({ startX: laneSpineX(0), endX: laneSpineX(0), labelX: 0 });
    });
  });
});

// V3.4 T70 Q14: a row the store dropped draws back from where it was last painted; one it added draws out.
describe("rows entering and leaving (V3.4 T70)", () => {
  /** Paints one timed frame; what text it drew. */
  function rig(rows: Row[]) {
    const s = mountShell(rows);
    setSettingsReduceMotion(false);
    let t = 10_000;
    vi.spyOn(performance, "now").mockImplementation(() => t);
    s.shell.startLoop();
    const frame = () => {
      t += 16;
      s.log.length = 0;
      s.shell.invalidate();
      runFrames(1);
      return s.log.filter((l) => l.startsWith("fillText(")).map((l) => l.slice(9).split(",")[0]);
    };
    return { ...s, frame };
  }

  test("a leaving row stays drawn from its last look, then goes", () => {
    const rows: Row[] = [
      { id: 1, start: 300, end: 360, topic: "A", col: [0, 0] },
      { id: 2, start: 400, end: 460, topic: "B", col: [0, 0] },
    ];
    const s = rig(rows);
    expect(s.frame()).toContain("B");
    rows.splice(1, 1);
    s.shell.rowsPresence({ entered: [], left: [2] });
    expect(s.frame()).toContain("B"); // its label, still near whole
    const later = Array.from({ length: 60 }, s.frame);
    expect(later[later.length - 1]).not.toContain("B");
    expect(later[later.length - 1]).toContain("A");
  });

  test("an entering row draws out: nothing of it at first, whole at the end", () => {
    const rows: Row[] = [{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }];
    const s = rig(rows);
    s.frame();
    rows.push({ id: 2, start: 400, end: 460, topic: "B", col: [1, 1] });
    s.shell.rowsPresence({ entered: [2], left: [] });
    expect(s.frame()).not.toContain("B");
    const later = Array.from({ length: 60 }, s.frame);
    expect(later[later.length - 1]).toContain("B");
  });

  test("with reduce motion a leaving row goes at once", () => {
    const rows: Row[] = [{ id: 1, start: 300, end: 360, topic: "A", col: [0, 0] }];
    const s = rig(rows);
    s.frame();
    setSettingsReduceMotion(true);
    rows.splice(0, 1);
    s.shell.rowsPresence({ entered: [], left: [1] });
    expect(s.frame()).not.toContain("A");
  });
});

// V3.4 T74 A1 (Q14, TEST-1): what a station may do today, by the kind of row it belongs to, pinned
// before the readers move onto station traits. Only `kindOptions` says how a canvas tells the shell
// what a row is; the expectations stay as they are through the swap.
describe("station rights by row kind (V3.4 T74 A1)", () => {
  type Kind = "free" | "plan" | "running" | "runningPlan";
  const KINDS: Kind[] = ["free", "plan", "running", "runningPlan"];
  const inPlan = (k: Kind) => k === "plan" || k === "runningPlan";
  const isRunning = (k: Kind) => k === "running" || k === "runningPlan";
  /** Now, 420.4: a running row's end (420) is now. */
  const NOW = 420.4;

  /** How a canvas says what row 1 is, as Home does (`TimelineCanvas.vue`: its stored span's facts); every other row is free. */
  function kindOptions(rows: Row[], kind: Kind): Partial<CanvasShellOptions<Row>> {
    const of = (id: number): Kind => (id === 1 ? kind : "free");
    return {
      storedSpan: (id) => {
        const row = rows.find((r) => r.id === id);
        return row
          ? { startAbs: row.start, endAbs: row.end, keepDoing: isRunning(of(id)), inPlan: inPlan(of(id)), startCol: row.col?.[0] ?? null, endCol: row.col?.[1] ?? null, startSlot: 0, endSlot: 0, turnMin: null }
          : null;
      },
      commitSnap: (m, step) => (inPlan(of(m.id)) ? planDragCommit(m, step) : null),
    };
  }

  function mountKind(rows: Row[], kind: Kind, patch: Partial<CanvasShellOptions<Row>> = {}) {
    vi.stubGlobal("document", { querySelector: () => null });
    scope?.stop();
    const s = mountShell(rows, { selectedId: () => 1, nowAbs: () => NOW, canPlay: () => true, ...kindOptions(rows, kind), ...patch });
    s.shell.startLoop();
    runFrames(1);
    return s;
  }

  /** Each kind's result, in KINDS order. */
  async function byKind<T>(run: (kind: Kind) => T | Promise<T>): Promise<Record<Kind, T>> {
    const out = {} as Record<Kind, T>;
    for (const k of KINDS) out[k] = await run(k);
    return out;
  }

  const subject = (): Row => ({ id: 1, start: 300, end: 420, topic: "S", col: [0, 0] });

  test("menus: each station's two columns", async () => {
    const got = await byKind((k) => mountKind([subject()], k).shell.menus.value?.menus.map((m) => [m.station, m.left, m.right]));
    const right = ["autoTurn", "delete"];
    expect(got).toEqual({
      free: [["start", ["up", "down", "now"], right], ["end", ["up", "down", "play", "now"], right]],
      plan: [["start", [], right], ["end", [], right]],
      running: [["start", ["up", "down", "now"], right], ["end", ["pause"], right]],
      runningPlan: [["start", [], right], ["end", ["pause"], right]],
    });
  });

  test("menu moves: Now on a start, ↓ on the selected end", async () => {
    const key = { key: "ArrowDown", shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, preventDefault() {} } as unknown as KeyboardEvent;
    const got = await byKind((k) => {
      const s = mountKind([subject()], k);
      const startLeft = s.shell.menus.value?.menus.find((m) => m.station === "start")?.left ?? [];
      if (startLeft.includes("now")) s.shell.menuAct("start", "now", false);
      s.shell.menuPick("end");
      s.shell.onStationKey(key);
      return s.persisted;
    });
    expect(got).toEqual({
      free: [{ start: 420, end: 420 }, { start: 300, end: 421 }], // Now past the end merges into a Dot; ↓ is the stored row's
      plan: [],
      running: [{ start: 419, end: 420 }], // a minute before now; its end has no ↓
      runningPlan: [],
    });
  });

  test("drags: each station 20 minutes down and 3 columns right", async () => {
    const got = await byKind(async (k) => {
      const start = mountKind([subject()], k);
      await dragStation(start, [0, 300], [3, 320]);
      const end = mountKind([subject()], k);
      await dragStation(end, [0, 420], [3, 440]);
      return { start: [start.persisted, start.settledColumns], end: [end.persisted, end.settledColumns] };
    });
    const movedStart = [[{ start: 320, end: 420 }], [{ startCol: 3, endCol: 0, startSlot: 0, endSlot: 0 }]];
    const sidewaysStart = [[{ start: 300, end: 420 }], [{ startCol: 3, endCol: 0, startSlot: 0, endSlot: 0 }]];
    const movedEnd = [[{ start: 300, end: 440 }], [{ startCol: 0, endCol: 3, startSlot: 0, endSlot: 0 }]];
    const sidewaysEnd = [[{ start: 300, end: 420 }], [{ startCol: 0, endCol: 3, startSlot: 0, endSlot: 0 }]];
    expect(got).toEqual({
      free: { start: movedStart, end: movedEnd },
      plan: { start: sidewaysStart, end: sidewaysEnd },
      running: { start: movedStart, end: sidewaysEnd }, // T74 A5 (Q2): a now end moves sideways, its time kept (was: no drag)
      runningPlan: { start: sidewaysStart, end: sidewaysEnd },
    });
  });

  // The join picker: row 2's end (40) is the only station row 1's start (60) may join, and the other
  // way round; row 3's start (450) the same for row 1's end (420). Everything else is over 6 hours away.
  const joinRows = (): Row[] => [
    { id: 1, start: 60, end: 420, topic: "S", col: [0, 0] },
    { id: 2, start: 10, end: 40, topic: "P", col: [2, 2] },
    { id: 3, start: 450, end: 500, topic: "Q", col: [3, 3] },
  ];
  async function opens(s: ReturnType<typeof mountShell>, col: number, minute: number): Promise<boolean> {
    s.scroll.down(laneSpineX(col), y(minute));
    await s.scroll.up(laneSpineX(col), y(minute));
    await flush();
    s.log.length = 0;
    s.shell.invalidate();
    runFrames(1);
    return s.log.includes("strokeStyle=#6b675e"); // the ghosts
  }

  test("the join picker: from each station, and to it", async () => {
    const got = await byKind(async (k) => ({
      fromStart: await opens(mountKind(joinRows(), k), 0, 60),
      fromEnd: await opens(mountKind(joinRows(), k), 0, 420),
      toStart: await opens(mountKind(joinRows(), k), 2, 40),
      toEnd: await opens(mountKind(joinRows(), k), 3, 450),
    }));
    expect(got).toEqual({
      free: { fromStart: true, fromEnd: true, toStart: true, toEnd: true },
      plan: { fromStart: false, fromEnd: false, toStart: false, toEnd: false }, // T74 A5 (Q20): never a partner either (was offered)
      running: { fromStart: true, fromEnd: false, toStart: true, toEnd: false },
      runningPlan: { fromStart: false, fromEnd: false, toStart: false, toEnd: false },
    });
  });

  // Junctions at both of row 1's stations: row 2 ends at its start, row 3 starts at its end.
  const junctionRows = (): Row[] => [
    subject(),
    { id: 2, start: 200, end: 300, topic: "J", col: [0, 0] },
    { id: 3, start: 420, end: 480, topic: "K", col: [0, 0] },
  ];

  test("junction mode: the toggle, greyed when locked; with the start's mode on, what greys", async () => {
    const got = await byKind((k) => {
      const s = mountKind(junctionRows(), k);
      const before = s.shell.menus.value?.menus.map((m) => [m.station, m.left, m.greyed]);
      s.shell.menuAct("start", "junction", false);
      runFrames(1);
      const on = s.shell.menus.value?.menus.find((m) => m.station === "start");
      return { before, startOn: [on?.pressed, on?.greyed] };
    });
    expect(got).toEqual({
      free: {
        before: [["start", ["up", "down", "now", "junction"], []], ["end", ["up", "down", "play", "now", "junction"], []]],
        startOn: [["junction"], ["autoTurn", "delete"]],
      },
      plan: {
        before: [["start", ["junction"], ["junction"]], ["end", ["junction"], ["junction"]]],
        startOn: [[], ["junction"]],
      },
      running: {
        before: [["start", ["up", "down", "now", "junction"], []], ["end", ["pause", "junction"], ["junction"]]],
        startOn: [["junction"], ["autoTurn", "delete", "now"]],
      },
      runningPlan: {
        before: [["start", ["junction"], ["junction"]], ["end", ["pause", "junction"], ["junction"]]],
        startOn: [[], ["junction"]],
      },
    });
  });

  test("Auto turn: the Line placed by Compact metro; a running end too (T74 A5, Q16)", async () => {
    const got = await byKind((k) => {
      const settled: DropCommit[] = [];
      const s = mountKind([{ ...subject(), col: [3, 3] }], k, { persistSettle: async (d) => void settled.push(d) });
      s.shell.menuAct("start", "autoTurn", false);
      return settled.map((d) => d.columns);
    });
    const placed = [{ startCol: 0, endCol: 0, startSlot: 0, endSlot: 0 }];
    expect(got).toEqual({ free: placed, plan: placed, running: placed, runningPlan: placed }); // was: a running end kept its column
  });

  test("a running end's drop (T74 A5, Q2, Q5): no time tag while held; its time kept, no partner, beside a start at now", async () => {
    const rows = (): Row[] => [subject(), { id: 2, start: 420, end: 480, topic: "K", col: [3, 3] }];
    const run = async (k: Kind) => {
      const joins: (number | undefined)[] = [];
      const s = mountKind(rows(), k, {
        persistSettle: async (d) => {
          s.persisted.push({ start: d.commitStartAbs, end: d.commitEndAbs });
          s.settledColumns.push(d.columns);
          joins.push(d.joinedTo);
        },
      });
      s.scroll.down(laneSpineX(0), y(420));
      s.scroll.move(laneSpineX(3), y(422));
      s.log.length = 0;
      runFrames(1);
      const tag = s.log.some((l) => /^fillText\(t4\d\d,/.test(l)); // the drag's time tag: one time alone
      await s.scroll.up(laneSpineX(3), y(422));
      runFrames(2);
      await flush();
      return { tag, saved: s.persisted, joins };
    };
    expect(await run("free")).toEqual({ tag: true, saved: [{ start: 300, end: 420 }], joins: [2] }); // pulled onto K's start, joined
    expect(await run("running")).toEqual({ tag: false, saved: [{ start: 300, end: 420 }], joins: [undefined] });
  });

  describe("camera motion (V3.4 T77)", () => {
    test("Home sends wheel and touchpad steps to one spring, with native scrolling for reduced motion", async () => {
      const { useTimelineViewport } = await import("../../src/composables/useTimelineViewport");
      const viewport = useTimelineViewport();
      const scrollBy = vi.fn();
      const s = mountShell([], {
        camera: { ...viewport, scrollBy, syncFocusedFromScroll: viewport.syncFocusedDateFromScroll },
      });
      s.scroll.wheel(100);
      expect(scrollBy).not.toHaveBeenCalled();
      setSettingsReduceMotion(false);
      s.scroll.wheel(100);
      s.scroll.wheel(-5);
      s.scroll.wheel(3, 1);
      expect(scrollBy.mock.calls.slice(0, 2)).toEqual([[120], [-6]]);
      expect(scrollBy.mock.calls[2][0]).toBeCloseTo(122.4);
      expect(s.scroll.el.scrollTop).toBe(0);
    });

    test("sandbox: a wheel notch goes to the camera spring at twice its delta, no jump; a touchpad moves at once and stops the camera", () => {
      setSettingsReduceMotion(false);
      const s = mountShell([]);
      s.scroll.wheel(100);
      s.scroll.wheel(3, 1); // a line notch
      expect([s.cameraCalls, s.scroll.el.scrollTop]).toEqual([["scrollBy:200", "scrollBy:96"], 0]);
      s.scroll.wheel(12);
      expect([s.cameraCalls[s.cameraCalls.length - 1], s.scroll.el.scrollTop]).toEqual(["stop", 12]);
    });

    test("Q6: a press stops the camera", () => {
      const s = mountShell([]);
      s.scroll.down(laneSpineX(0), y(100));
      expect(s.cameraCalls).toEqual(["stop"]);
    });

    test("Q2: a requested scroll lands once the page has grown, in the same tick", async () => {
      const s = mountShell([]);
      // The page: its height set by a render, queued here after the shell's own watchers, as a child's is.
      let height = VH * 2;
      let top = 0;
      Object.defineProperty(s.scroll.el, "scrollHeight", { get: () => height });
      Object.defineProperty(s.scroll.el, "scrollTop", {
        get: () => top,
        set: (v: number) => (top = Math.min(height - VH, Math.max(0, v))),
      });
      scope.run(() => watch(s.zoom, () => (height = VH * 4)));
      s.requestScroll(2500);
      s.zoom.value = 200;
      await flush();
      expect(top).toBe(2500);
    });
  });
});

describe("gap ghosts (V3.4 T80)", () => {
  const A: Row = { id: 1, start: 100, end: 160, topic: "A", col: [0, 0] };
  const B: Row = { id: 2, start: 280, end: 340, topic: "B", col: [0, 0] };
  const X = laneSpineX(0);
  const MID = y(220);

  /** Home, its ghosts on, now far later. `clicked`: what each click asked to be created. */
  function mountHome(rows: Row[] = [A, B], patch: Partial<CanvasShellOptions<Row>> = {}) {
    const clicked: string[] = [];
    const gaps: CanvasShellOptions<Row>["gaps"] = {
      limitMin: () => 540,
      savedTimes: (id) => ({ startAt: `start-${id}`, endAt: `end-${id}` }),
      create: async ({ from, to }) => {
        clicked.push(`${from.at} > ${to.at}`);
        return { id: 99 };
      },
    };
    const s = mountShell(rows, { nowAbs: () => 5000, gaps, ...patch });
    s.shell.startLoop();
    runFrames(1);
    return { ...s, clicked };
  }
  let t = 10_000;
  /** The next frame's log, 16 ms on. */
  function painted(s: { log: string[]; shell: { invalidate: () => void } }): string[] {
    t += 16;
    s.shell.invalidate();
    s.log.length = 0;
    runFrames(1);
    return [...s.log];
  }
  const isDot = (l: string) => /^roundRect\(0,-2,[\d.]+,4,/.test(l);
  const dots = (s: Parameters<typeof painted>[0]) => painted(s).filter(isDot).length;
  const pill = (s: Parameters<typeof painted>[0]) => painted(s).find((l) => l.startsWith("fillText(t160 – t280,"));
  const REST = 20; // 250 px of dots, 13 px apart

  test("the journey has one action per empty stretch and uses the canvas's saved endpoints", async () => {
    const s = mountHome();
    const [gap] = s.shell.listGaps(0);
    expect([gap.from.id, gap.to.id, gap.first]).toEqual([1, 2, true]);
    expect(s.shell.listGaps(1440)).toEqual([]);
    s.shell.setPreview("pack");
    expect(s.shell.listGaps(0)).toEqual([]);
    expect(await s.shell.fillGap(gap)).toBeNull();
    expect(s.clicked).toEqual([]);
    s.shell.setPreview(null);
    const created = s.shell.fillGap(gap);
    expect(await s.shell.fillGap(gap)).toBeNull();
    expect(await created).toBe(99);
    expect(s.clicked).toEqual(["end-1 > start-2"]);
  });

  test("the journey respects the gap limit, excludes cross-day gaps and stays off in the sandbox", () => {
    expect(mountHome([A, B], { nowAbs: () => 150 }).shell.listGaps(0)).toEqual([]);
    expect(mountHome([{ ...A, start: 1350, end: 1410 }], { nowAbs: () => 1460 }).shell.listGaps(0)).toEqual([]);
    expect(mountShell([A, B]).shell.listGaps(0)).toEqual([]);
  });

  test("Q5: Home's alone: the sandbox gives none; Off gives none", () => {
    expect(dots(mountHome())).toBe(REST);
    const sandbox = mountShell([A, B], { nowAbs: () => 5000 });
    sandbox.shell.startLoop();
    expect(dots(sandbox)).toBe(0);
    const off = { limitMin: () => 0, savedTimes: () => null, create: async () => ({ id: 1 }) };
    expect(dots(mountHome([A, B], { gaps: off }))).toBe(0);
  });

  test("under every Line and station", () => {
    const log = painted(mountHome());
    expect(log.filter(isDot)).toHaveLength(REST);
    expect(log.lastIndexOf(log.filter(isDot)[REST - 1])).toBeLessThan(log.findIndex((l) => l === "strokeStyle=#4670F6"));
  });

  test("Q4: from the last end straight down to now", () => {
    expect(dots(mountHome([A], { nowAbs: () => 280 }))).toBe(REST);
  });

  test("Q6: none shorter than 16 px between its rings", () => {
    const gap = (minutes: number) => dots(mountHome([A, { ...B, start: 160 + minutes }]));
    expect([gap(17), gap(18)]).toEqual([0, 3]); // 35.4 and 37.5 px, less two rings of 9.75
  });

  test("the ghost to Now becomes clickable at 8 clear pixels and leaves the station selectable", async () => {
    const end = 156;
    let now = end + 8.99;
    const s = mountHome([{ ...A, end }], { nowAbs: () => now });
    const point = y(end) + 16;
    expect(dots(s)).toBe(0);
    s.scroll.move(X, point);
    expect(s.scroll.el.style.cursor).not.toBe("pointer");
    now = end + 9; // 18.75 px, less 9.75 for the ring and 1 for the Now stroke
    expect(dots(s)).toBeGreaterThan(0);
    s.scroll.move(X, point);
    expect(s.scroll.el.style.cursor).toBe("pointer");
    s.scroll.down(X, y(end));
    await s.scroll.up(X, y(end));
    await flush();
    expect(s.clicked).toEqual([]);
    expect(s.calls).toContain("select:1");
    s.scroll.down(X, point);
    await s.scroll.up(X, point);
    await flush();
    expect(s.clicked).toEqual(["end-1 > null"]);
    expect(s.created).toEqual([]);
  });

  test("zoom can reveal a three-minute gap to Now on the canvas alone", async () => {
    const s = mountHome([A], {
      nowAbs: () => A.end + 3,
      contentYAtAbs: (m) => y(A.end) + (m - A.end) * 6.3,
    });
    expect(dots(s)).toBeGreaterThan(0);
    expect(s.shell.listGaps(0)).toEqual([]);
    s.scroll.down(X, y(A.end) + 16);
    await s.scroll.up(X, y(A.end) + 16);
    await flush();
    expect(s.clicked).toEqual(["end-1 > null"]);
  });

  test("Q10: hidden while a drag moves, not on a mere press; back after it", async () => {
    const s = mountHome();
    s.scroll.down(X, y(130));
    expect(dots(s)).toBe(REST);
    s.scroll.move(X, y(140));
    expect(dots(s)).toBe(0);
    await s.scroll.up(X, y(140));
    await flush();
    expect(dots(s)).toBe(REST);
  });

  test("Q10: hidden while drawing, placing in Precision, previewing a sort, picking a join or a day", async () => {
    const drawing = mountHome();
    drawing.scroll.down(X + 150, MID);
    expect(dots(drawing)).toBe(0);
    const precision = mountHome([A, B], { createMethod: ref<CreateMethod>("precision") });
    precision.scroll.down(X + 150, MID);
    await precision.scroll.up(X + 150, MID);
    expect(dots(precision)).toBe(0);
    const preview = mountHome();
    preview.shell.setPreview("pack");
    expect(dots(preview)).toBe(0);
    const picking = mountHome([A, B], { selectedId: () => 1 });
    picking.scroll.down(X, y(160));
    await picking.scroll.up(X, y(160));
    await flush();
    expect(dots(picking)).toBe(0);
  });

  test("Q10: hidden in junction mode", () => {
    const C: Row = { id: 3, start: 340, end: 400, topic: "C", col: [0, 0] };
    const s = mountHome([A, B, C], { selectedId: () => 3, persistGroup: () => {} });
    expect(dots(s)).toBe(REST);
    s.scroll.dbl(X, y(340));
    expect(dots(s)).toBe(0);
  });

  test("Q9: hovered, its times in the pill and a hand; both gone off it", () => {
    const s = mountHome();
    expect(pill(s)).toBeUndefined();
    s.scroll.move(X + 7, MID);
    expect(s.scroll.el.style.cursor).toBe("pointer");
    expect(dots(s)).toBe(REST * 2); // the dark ones over those at rest
    expect(pill(s)).toBeDefined();
    s.scroll.move(X + 60, MID);
    expect(s.scroll.el.style.cursor).toBe("crosshair");
    expect(pill(s)).toBeUndefined();
  });

  test("Q9: a gap's others dim while one is hovered; Q20: a second one answers along its whole length", () => {
    const D: Row = { id: 3, start: 290, end: 340, topic: "D", col: [1, 1] };
    const s = mountHome([A, B, D]);
    const alphas = () => new Set(painted(s).filter((l, i, all) => all.slice(i + 1, i + 6).some(isDot) && l.startsWith("globalAlpha=")));
    expect(alphas()).not.toContain("globalAlpha=0.32");
    s.scroll.move(laneSpineX(1), y(270)); // on the second one's end, clear of the first
    expect(alphas()).toContain("globalAlpha=0.32"); // 45% × 0.7
    expect(painted(s).some((l) => l.startsWith("fillText(t160 – t290,"))).toBe(true);
    s.scroll.move((laneSpineX(0) + laneSpineX(1)) / 2, y(225)); // its clear middle
    expect(painted(s).some((l) => l.startsWith("fillText(t160 – t290,"))).toBe(true);
  });

  test("Q11, Q12: a click asks for the Line between the two saved times; nothing is drawn", async () => {
    const s = mountHome();
    s.scroll.down(X + 7, MID);
    await s.scroll.up(X + 7, MID);
    await flush();
    expect(s.clicked).toEqual(["end-1 > start-2"]);
    expect(s.created).toEqual([]);
  });

  test("Q4: up to now, its end has no saved time", async () => {
    const s = mountHome([A], { nowAbs: () => 280.5 });
    s.scroll.down(X, MID);
    await s.scroll.up(X, MID);
    await flush();
    expect(s.clicked).toEqual(["end-1 > null"]);
  });

  test("Q11: a drag from it draws; its stations and Lines win", async () => {
    const s = mountHome();
    s.scroll.down(X, MID);
    s.scroll.move(X, y(250));
    await s.scroll.up(X, y(250));
    await flush();
    expect(s.created).toEqual([[220, 250]]);
    s.scroll.down(X, y(162)); // on A's end ring, the ghost under it
    await s.scroll.up(X, y(162));
    await flush();
    expect(s.clicked).toEqual([]);
    expect(s.calls).toContain("select:1");
  });

  test("Q13: the clicked one stays, dark, under the new Line until that has drawn out", async () => {
    setSettingsReduceMotion(false);
    vi.spyOn(performance, "now").mockImplementation(() => t);
    const rows = [A, B];
    const gaps: CanvasShellOptions<Row>["gaps"] = {
      limitMin: () => 540,
      savedTimes: (id) => ({ startAt: `${id}`, endAt: `${id}` }),
      create: async () => {
        rows.push({ id: 99, start: 160, end: 280, topic: "", col: [0, 0] }); // as the store does: the row, then its entrance
        s.shell.syncRows();
        s.shell.rowsPresence({ entered: [99], left: [] });
        return { id: 99 };
      },
    };
    const s = mountHome(rows, { gaps });
    s.scroll.down(X, MID);
    await s.scroll.up(X, MID);
    await flush();
    const frames = Array.from({ length: 80 }, () => painted(s).filter(isDot).length);
    const gone = frames.indexOf(0);
    expect(gone).toBeGreaterThan(10);
    expect(frames.slice(0, gone).every((n) => n >= REST)).toBe(true); // whole to the last, never a fade
    expect(frames[gone - 1]).toBeGreaterThanOrEqual(REST * 2 - 1); // at rest and, over them, the dark ones
    expect(frames.slice(gone).every((n) => n === 0)).toBe(true);
  });

  /** A press and release on the ghost, the press itself doing `onDown`, a frame between them; what the click asked for. */
  async function clickWhere(rows: Row[], onDown: () => void) {
    const asked: [string, number, string | null, number][] = [];
    const gaps: CanvasShellOptions<Row>["gaps"] = {
      limitMin: () => 540,
      savedTimes: (id) => ({ startAt: `start-${id}`, endAt: `end-${id}` }),
      create: async ({ from, to }) => {
        asked.push([from.at, from.slot, to.at, to.slot]);
        return { id: 99 };
      },
    };
    const s = mountHome(rows, {
      gaps,
      onEmptyDown: () => {
        onDown();
        s.shell.syncRows();
      },
    });
    s.scroll.down(X, MID);
    painted(s);
    await s.scroll.up(X, MID);
    await flush();
    return asked;
  }

  test("CHK-1: the press discards the activity beside it: the click still makes the Line it showed", async () => {
    const before = [{ ...A }, { ...B }];
    expect(await clickWhere(before, () => void before.splice(0, 1))).toEqual([["end-1", 0, "start-2", 0]]);
    const after = [{ ...A }, { ...B }];
    expect(await clickWhere(after, () => void after.splice(1, 1))).toEqual([["end-1", 0, "start-2", 0]]);
  });

  test("CHK-1: the press ends a move that shifts its neighbour's lane: the Line joins it where it is now", async () => {
    const rows: Row[] = [{ ...A, slot: [1, 1] }, { ...B }];
    const toCentre = (row: Row) => () => {
      row.slot = [0, 0];
    };
    expect(await clickWhere(rows, toCentre(rows[0]))).toEqual([["end-1", 0, "start-2", 0]]);
    const toNow: Row[] = [{ ...A, slot: [1, 1] }];
    const asked: number[][] = [];
    const s = mountHome(toNow, {
      nowAbs: () => 280,
      gaps: { limitMin: () => 540, savedTimes: () => ({ startAt: "s", endAt: "e" }), create: async ({ from, to }) => (asked.push([from.slot, to.slot]), { id: 99 }) },
      onEmptyDown: toCentre(toNow[0]),
    });
    s.scroll.down(stationX(0, 1), MID);
    await s.scroll.up(stationX(0, 1), MID); // no frame between: the lanes are read at the click
    await flush();
    expect(asked).toEqual([[0, 0]]); // now's end has no station of its own: straight down from the start
  });

  test("CHK-3: Off, no activity is read", () => {
    const savedTimes = vi.fn(() => null);
    painted(mountHome([A, B], { gaps: { limitMin: () => 0, savedTimes, create: async () => ({ id: 1 }) } }));
    expect(savedTimes).not.toHaveBeenCalled();
  });

  test("a double click asks once", async () => {
    const s = mountHome();
    for (let i = 0; i < 2; i++) {
      s.scroll.down(X, MID);
      void s.scroll.up(X, MID);
    }
    await flush();
    expect(s.clicked).toHaveLength(1);
  });

  test("a new midnight to count from: the ghosts are at their new places at once, none left at the old", () => {
    setSettingsReduceMotion(false);
    vi.spyOn(performance, "now").mockImplementation(() => t);
    const rows = [{ ...A }, { ...B }];
    const s = mountHome(rows);
    for (const r of rows) {
      r.start += 100;
      r.end += 100;
    }
    s.shell.forgetRows();
    const log = painted(s);
    const tops = log.filter((l, i) => l.startsWith("translate(") && log.slice(i, i + 4).some(isDot)).map((l) => Number(/,([\d.]+)/.exec(l)![1]));
    expect([tops.length, Math.round(Math.min(...tops))]).toEqual([REST, Math.round(y(260))]);
    expect(log).toContain("globalAlpha=0.45");
  });

  test("a create that fails leaves the ghost as it was", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const gaps = { limitMin: () => 540, savedTimes: (id: number) => ({ startAt: `${id}`, endAt: `${id}` }), create: async () => Promise.reject(new Error("disk full")) };
    const s = mountHome([A, B], { gaps });
    s.scroll.down(X, MID);
    await s.scroll.up(X, MID);
    await flush();
    expect(dots(s)).toBe(REST);
    expect(console.error).toHaveBeenCalled();
  });

  test("it waits while an activity beside it is still moving or drawing out", () => {
    setSettingsReduceMotion(false);
    vi.spyOn(performance, "now").mockImplementation(() => t);
    const rows = [{ ...A }, { ...B }];
    const s = mountHome(rows);
    expect(dots(s)).toBe(REST);
    rows[1].col = [2, 2]; // an undo slides B two columns over
    s.shell.syncRows();
    const places = () => painted(s).filter((l, i, all) => l.startsWith("translate(") && all.slice(i, i + 4).some(isDot));
    const x = (l: string) => Number(/^translate\(([\d.]+)/.exec(l)![1]);
    expect(places().every((l) => x(l) < X + 1)).toBe(true); // only the old one, fading where it was
    for (let i = 0; i < 24; i++) painted(s);
    expect(places()).toEqual([]);
    for (let i = 0; i < 100; i++) painted(s);
    expect(Math.max(...places().map(x))).toBeGreaterThan(laneSpineX(1));
  });
});
