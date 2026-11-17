// The canvas shell both canvases share (V3.3 T41), driven like the app drives it: a scroll
// element's pointer events, animation frames run by hand, a recording 2D context.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { effectScope, ref, type EffectScope } from "vue";
import { useCanvasShell, type CanvasShellOptions } from "../../src/composables/useCanvasShell";
import type { CreateMethod } from "../../src/composables/useCreateMethod";
import type { CanvasEntry, LaneBand } from "../../src/lib/timeline/canvasKit/bands";
import { laneSpineX } from "../../src/lib/timeline/canvasKit/laneGeometry";
import { planDragCommit } from "../../src/lib/timeline/planMath";
import { setSettingsReduceMotion } from "../../src/lib/timeline/spring";
import { recordingCtx, stubTokens } from "../support/canvas";

/** 100% zoom, 1000 px viewport: a day is 3000 px, so minute m sits at y = m × 25 / 12. */
const VH = 1000;
const PX_PER_MIN = (VH * 3) / 1440;
const y = (minutes: number) => minutes * PX_PER_MIN;

type Row = { id: number; start: number; end: number; topic: string };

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
  };
  const pointer = (clientX: number, clientY: number) => ({ button: 0, pointerId: 1, clientX, clientY });
  return {
    el: el as unknown as HTMLElement,
    down: (x: number, yy: number) => listeners.get("pointerdown")?.(pointer(x, yy)),
    move: (x: number, yy: number) => listeners.get("pointermove")?.(pointer(x, yy)),
    up: (x: number, yy: number) => listeners.get("pointerup")?.(pointer(x, yy)),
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
  /** 100%: a minute is 4+ px, so the shell snaps to 1 minute; 10%: under 1.5 px, so 5 (T60). */
  const zoom = ref(100);

  const entry = (row: Row): CanvasEntry<Row> => {
    const m = shell.manip.value;
    const live = m?.id === row.id ? { start: m.previewStartAbs, end: m.previewEndAbs } : row;
    return {
      id: row.id,
      uuid: `u${row.id}`,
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
      scrollRequestId: ref(0),
      dayPickActive: ref(false),
      axisChromeVisible: ref(true),
      setViewportHeight() {},
      setScrollTop() {},
      syncFocusedFromScroll() {},
      nudgeZoom() {},
      takePendingScroll: () => null,
    },
    clock: {
      absAtY: (contentY) => contentY / PX_PER_MIN,
      clamp: (abs) => Math.max(0, Math.min(10_000, abs)),
      maxAbs: () => 10_000,
    },
    contentYAtAbs: (abs) => y(abs),
    bands: {
      gridDays: () => [{ index: 0, top: 0 }],
      paintBands: (top) => [band(top)],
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
    lanesKey: "test-lanes",
    createMethod: ref<CreateMethod>("draw"),
    precisionBusy: ref(false),
    selectedId: () => null,
    storedSpan: (id) => {
      const row = rows.find((r) => r.id === id);
      return row ? { startAbs: row.start, endAbs: row.end, uuid: `u${id}`, keepDoing: false } : null;
    },
    persistCreate: async (start, end) => {
      created.push([start, end]);
      return { id: 99 };
    },
    persistSettle: async (settled) => {
      persisted.push({ start: settled.commitStartAbs, end: settled.commitEndAbs });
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
  shell.reloadLanePrefs();
  shell.attach();
  return { shell, scroll, log, calls, persisted, created, zoom };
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
    const settle = s.shell.getYSettle();
    expect(settle?.id).toBe(1);
    const a = settle!.startSpring.value;
    const b = settle!.endSpring.value;
    expect(s.shell.movingSpan(1)).toEqual({ startAbs: Math.min(a, b), endAbs: Math.max(a, b) });
    runFrames(400);
    await flush();
    expect(s.shell.movingSpan(1)).toBeNull();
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
      const x = laneSpineX(0);
      s.scroll.down(x, y(501.4));
      s.scroll.move(x, y(558.6));
      await s.scroll.up(x, y(558.6));
      return [s.calls, s.created];
    };
    expect(await draw(100)).toEqual([["empty", "created:99"], [[501, 559]]]);
    expect(await draw(10)).toEqual([["empty", "created:99"], [[500, 560]]]);
  });

  test("hitFirst wins over the rows (Home's mini menu)", async () => {
    const specials: string[] = [];
    const s = mountShell([{ id: 1, start: 300, end: 360, topic: "A" }], {
      hitFirst: (x) => (x > 300 ? { id: 1, zone: "menu" } : null),
      onSpecialHit: (id, zone) => {
        specials.push(`${id}:${zone}`);
        return true;
      },
    });
    s.scroll.down(350, y(330));
    expect(specials).toEqual(["1:menu"]);
  });

  test("a sideways drop onto an overlapping row swaps their lanes (prefs by uuid)", async () => {
    const s = mountShell([
      { id: 1, start: 300, end: 360, topic: "A" },
      { id: 2, start: 300, end: 360, topic: "B" },
    ]);
    s.scroll.down(laneSpineX(0), y(330));
    s.scroll.move(laneSpineX(1), y(330));
    await s.scroll.up(laneSpineX(1), y(330));
    expect(JSON.parse(localStorage.getItem("test-lanes") ?? "{}")).toMatchObject({ u1: 1 });
  });
});
