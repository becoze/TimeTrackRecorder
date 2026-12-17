// Characterization (V3.3 T43 Step 0): the canvas gesture handlers both canvases share, driven
// through a recording host. Each scenario logs the host calls and the gesture state per event.
import { beforeEach, describe, expect, test, vi } from "vitest";
import { ref } from "vue";
import { useCanvasGestures, type GestureHost } from "../../src/composables/useCanvasGestures";
import type { CreateMethod } from "../../src/composables/useCreateMethod";
import { snapAbsMinutes } from "../../src/lib/timeline/canvasKit/clock";
import type { HitResult } from "../../src/lib/timeline/canvasKit/types";

type Hit = HitResult | { id: number; zone: "menu" } | null;

/** Content y = minutes (1 px per minute), canvas starts at client (0, 0), 400 × 1000 view. */
function setup(opts: { method?: CreateMethod; hit?: (x: number, y: number) => Hit; noEl?: boolean; reject?: boolean; running?: boolean; gapAt?: GestureHost["gapAt"] } = {}) {
  const log: string[] = [];
  const classes = new Set<string>();
  const el = {
    clientWidth: 400,
    clientHeight: 1000,
    scrollTop: 0,
    scrollHeight: 20_000,
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 400, bottom: 1000, width: 400, height: 1000 }),
    setPointerCapture: (id: number) => log.push(`capture ${id}`),
    classList: {
      add: (c: string) => classes.add(c),
      remove: (c: string) => classes.delete(c),
    },
  };
  const createMethod = ref<CreateMethod>(opts.method ?? "draw");
  const host: GestureHost = {
    clock: {
      absAtY: (y) => y,
      snap: (abs) => snapAbsMinutes(abs, 5), // the host's clock, zoomed out (the shell picks the unit, T60)
      clamp: (abs) => Math.max(0, Math.min(10_000, abs)),
      maxAbs: () => 10_000,
    },
    createMethod,
    precisionBusy: ref(false),
    getScrollEl: () => (opts.noEl ? null : (el as unknown as HTMLElement)),
    hitTest: (x, y) => (opts.hit ? opts.hit(x, y) : null),
    getSpan: (id) => (id === 404 ? null : { startAbs: 300, endAbs: id === 2 ? 300 : 400, originLane: 0, running: !!opts.running, inPlan: false }),
    onBeginManip: (id) => log.push(`beginManip ${id}`),
    onManipPreview: () => log.push("manipPreview"),
    persist: async (start, end) => void (opts.gapAt && log.push(`persist ${start} ${end}`)),
    onInvalidate: () => log.push("invalidate"),
    onSelect: (id) => log.push(`select ${id}`),
    onEmptyDown: () => log.push("emptyDown"),
    rejectCreateAt: opts.reject ? () => true : undefined,
    onCreated: () => log.push("created"),
    onCommitManip: async () => undefined,
    onSpecialHit: (id, zone) => {
      log.push(`special ${id} ${zone}`);
      return true;
    },
    setHoverCursor: (zone) => log.push(`cursor ${zone}`),
    gapAt: opts.gapAt,
    onGapClick: async ({ key }) => void log.push(`gap ${key}`),
  };
  const g = useCanvasGestures(host);
  const state = () => ({
    origin: g.pointerOrigin.value
      ? (({ drawing, precisionHold, manipulating, pendingEndClick, hitZone }) => ({ drawing, precisionHold, manipulating, pendingEndClick, hitZone }))(g.pointerOrigin.value)
      : null,
    preview: g.preview.value,
    manip: g.manip.value ? { mode: g.manip.value.mode, start: g.manip.value.previewStartAbs, end: g.manip.value.previewEndAbs, moved: g.manip.value.moved } : null,
    precision: { ...g.precision.value },
    hover: g.hoverHit.value,
    busy: host.precisionBusy.value,
    drawingClass: classes.has("is-drawing"),
  });
  /** Run one event (and any promise it starts) and return what it did. */
  const step = async (name: string, fn: () => unknown) => {
    log.length = 0;
    await fn();
    for (let i = 0; i < 5; i++) await Promise.resolve();
    return { event: name, calls: [...log], ...state() };
  };
  const ev = (x: number, y: number, patch: Partial<PointerEvent> = {}) =>
    ({ button: 0, pointerId: 1, clientX: x, clientY: y, ...patch }) as PointerEvent;
  return { g, step, ev, createMethod };
}

/** Run steps one after another. */
async function seq<T>(steps: (() => Promise<T>)[]): Promise<T[]> {
  const out: T[] = [];
  for (const run of steps) out.push(await run());
  return out;
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => undefined);
});

describe("onPointerDown: T43 gap cases", () => {
  test("ignored: right button, no scroll element", async () => {
    const a = setup();
    const b = setup({ noEl: true });
    expect(await seq([
      () => a.step("right button", () => a.g.onPointerDown(a.ev(200, 300, { button: 2 }))),
      () => b.step("no element", () => b.g.onPointerDown(b.ev(200, 300))),
    ])).toMatchSnapshot();
  });

  test("on the axis: nothing, or abort a precision placement", async () => {
    const s = setup({ method: "precision" });
    expect(await seq([
      () => s.step("axis, idle", () => s.g.onPointerDown(s.ev(20, 300))),
      () => s.step("precision down", () => s.g.onPointerDown(s.ev(200, 300))),
      () => s.step("precision up", () => s.g.onPointerUp(s.ev(200, 300))),
      () => s.step("axis while start committed", () => s.g.onPointerDown(s.ev(20, 300))),
    ])).toMatchSnapshot();
  });

  test("on an activity: mini menu, body, end handle; a hit aborts a precision placement", async () => {
    const zoneAt = (y: number): Hit => {
      if (y < 250) return { id: 7, zone: "menu" };
      if (y < 350) return { id: 1, zone: "body" };
      return { id: 1, zone: "endpoint-end" };
    };
    const s = setup({ method: "precision", hit: (x, y) => (x > 300 ? null : zoneAt(y)) });
    expect(await seq([
      () => s.step("menu", () => s.g.onPointerDown(s.ev(200, 200))),
      () => s.step("empty precision down", () => s.g.onPointerDown(s.ev(350, 300))),
      () => s.step("empty precision up", () => s.g.onPointerUp(s.ev(350, 300))),
      () => s.step("body while start committed", () => s.g.onPointerDown(s.ev(200, 300))),
      () => s.step("cancel", () => s.g.onPointerCancel(s.ev(200, 300))),
      () => s.step("end handle", () => s.g.onPointerDown(s.ev(200, 400))),
    ])).toMatchSnapshot();
  });

  test("empty space: rejected by the host (sandbox spacer)", async () => {
    const s = setup({ reject: true });
    expect(await s.step("rejected", () => s.g.onPointerDown(s.ev(200, 300)))).toMatchSnapshot();
  });

  test("precision: a second press while holding is ignored; draw after a switch aborts the placement", async () => {
    const s = setup({ method: "precision" });
    expect(await seq([
      () => s.step("hold start", () => s.g.onPointerDown(s.ev(200, 300))),
      () => s.step("second pointer while holding", () => s.g.onPointerDown(s.ev(220, 320, { pointerId: 2 }))),
      () => s.step("release start", () => s.g.onPointerUp(s.ev(200, 300))),
      () => s.step("hold end", () => s.g.onPointerDown(s.ev(200, 500))),
      () => s.step("release end", () => s.g.onPointerUp(s.ev(200, 500))),
      () => s.step("hold start again", () => s.g.onPointerDown(s.ev(200, 300))),
      () => s.step("release", () => s.g.onPointerUp(s.ev(200, 300))),
      () => s.step("switch to draw, press", () => {
        s.createMethod.value = "draw";
        s.g.onPointerDown(s.ev(200, 600));
      }),
    ])).toMatchSnapshot();
  });
});

describe("onPointerMove: T43 gap cases", () => {
  test("draw, precision hold and manip each follow the pointer; another pointer is ignored", async () => {
    const draw = setup();
    const prec = setup({ method: "precision" });
    const manip = setup({ hit: () => ({ id: 1, zone: "body" }) });
    expect(await seq([
      () => draw.step("draw down", () => draw.g.onPointerDown(draw.ev(200, 300))),
      () => draw.step("draw move", () => draw.g.onPointerMove(draw.ev(210, 420))),
      () => draw.step("other pointer", () => draw.g.onPointerMove(draw.ev(210, 600, { pointerId: 9 }))),
      () => prec.step("precision down", () => prec.g.onPointerDown(prec.ev(200, 300))),
      () => prec.step("precision move", () => prec.g.onPointerMove(prec.ev(200, 333))),
      () => manip.step("body down", () => manip.g.onPointerDown(manip.ev(200, 300))),
      () => manip.step("body move", () => manip.g.onPointerMove(manip.ev(200, 360))),
    ])).toMatchSnapshot();
  });

  test("a pending end click: small moves wait; a drag starts a resize; a running end's too, its time held (V3.4 T74 Q2)", async () => {
    const free = setup({ hit: () => ({ id: 1, zone: "endpoint-end" }) });
    const running = setup({ hit: () => ({ id: 1, zone: "endpoint-end" }), running: true }); // a running Doing: its end is now
    const dot = setup({ hit: () => ({ id: 2, zone: "dot" }) });
    const gone = setup({ hit: () => ({ id: 404, zone: "dot" }) });
    expect(await seq([
      () => free.step("end down", () => free.g.onPointerDown(free.ev(200, 400))),
      () => free.step("small move", () => free.g.onPointerMove(free.ev(203, 403))),
      () => free.step("drag", () => free.g.onPointerMove(free.ev(200, 450))),
      () => running.step("running end down", () => running.g.onPointerDown(running.ev(200, 400))),
      () => running.step("running end drag", () => running.g.onPointerMove(running.ev(200, 450))),
      () => dot.step("dot down", () => dot.g.onPointerDown(dot.ev(200, 300))),
      () => dot.step("dot drag", () => dot.g.onPointerMove(dot.ev(260, 330))),
      () => gone.step("vanished activity down", () => gone.g.onPointerDown(gone.ev(200, 300))),
      () => gone.step("vanished activity drag", () => gone.g.onPointerMove(gone.ev(200, 340))),
    ])).toMatchSnapshot();
  });

  test("hover: no element, the axis clears it, a change sets it, the same hit doesn't repeat; none during a placement", async () => {
    const noEl = setup({ noEl: true });
    const s = setup({ method: "precision", hit: (_x, y) => (y < 500 ? { id: 1, zone: "body" } : null) });
    expect(await seq([
      () => noEl.step("no element", () => noEl.g.onPointerMove(noEl.ev(200, 300))),
      () => s.step("axis, no hover", () => s.g.onPointerMove(s.ev(20, 300))),
      () => s.step("over activity", () => s.g.onPointerMove(s.ev(200, 300))),
      () => s.step("same activity", () => s.g.onPointerMove(s.ev(200, 310))),
      () => s.step("axis clears", () => s.g.onPointerMove(s.ev(20, 300))),
      () => s.step("over activity again", () => s.g.onPointerMove(s.ev(200, 300))),
      () => s.step("empty space", () => s.g.onPointerMove(s.ev(200, 700))),
      () => s.step("precision start", () => {
        s.g.onPointerDown(s.ev(200, 700));
        s.g.onPointerUp(s.ev(200, 700));
      }),
      () => s.step("move while start committed", () => s.g.onPointerMove(s.ev(200, 300))),
    ])).toMatchSnapshot();
  });
});

/** A ghost over an empty stretch (V3.4 T80 Q11): a click creates its Line; a drag draws as if it weren't there. */
describe("a press on a gap ghost", () => {
  const station = { id: 1, at: "2026-12-17T01:00:00.000Z", abs: 200, col: 0, slot: 0 };
  const ghost = { key: "g", gap: "200", first: true, from: station, to: { ...station, id: 2, abs: 600 } };
  const gapAt = (x: number, y: number) => (x < 250 && y > 200 && y < 600 ? ghost : null);

  test("press and release: its click, after the empty press; nothing drawn", async () => {
    const s = setup({ gapAt });
    const down = await s.step("down", () => s.g.onPointerDown(s.ev(200, 300)));
    expect(down).toMatchObject({ preview: null, precision: { phase: "idle" }, origin: { drawing: false, precisionHold: false, manipulating: false } });
    expect(down.calls).toEqual(["emptyDown", "capture 1", "invalidate"]);
    expect((await s.step("small move", () => s.g.onPointerMove(s.ev(204, 304)))).preview).toBeNull();
    const up = await s.step("up", () => s.g.onPointerUp(s.ev(204, 304)));
    expect(up.calls.filter((c) => c.startsWith("gap") || c.startsWith("persist"))).toEqual(["gap g"]);
    expect(up.origin).toBeNull();
    expect(up.drawingClass).toBe(false);
  });

  test("the same in Precision, before its first click", async () => {
    const s = setup({ gapAt, method: "precision" });
    expect((await s.step("down", () => s.g.onPointerDown(s.ev(200, 300)))).precision.phase).toBe("idle");
    expect((await s.step("up", () => s.g.onPointerUp(s.ev(200, 300)))).calls).toContain("gap g");
    expect(s.g.precision.value.phase).toBe("idle");
  });

  test("past 6 px it is a draw, from the press", async () => {
    const s = setup({ gapAt });
    await s.step("down", () => s.g.onPointerDown(s.ev(200, 300)));
    const drag = await s.step("drag", () => s.g.onPointerMove(s.ev(200, 360)));
    expect(drag).toMatchObject({ origin: { drawing: true }, preview: { startAbs: 300, endAbs: 360 } });
    expect((await s.step("up", () => s.g.onPointerUp(s.ev(200, 400)))).calls).toContain("persist 300 400");
  });

  test("past 6 px in Precision it holds the start, as a press on empty space", async () => {
    const s = setup({ gapAt, method: "precision" });
    await s.step("down", () => s.g.onPointerDown(s.ev(200, 300)));
    const drag = await s.step("drag", () => s.g.onPointerMove(s.ev(200, 360)));
    expect(drag).toMatchObject({ origin: { precisionHold: true }, precision: { phase: "holding_start", ghostAbs: 360 }, busy: true });
    expect((await s.step("up", () => s.g.onPointerUp(s.ev(200, 360)))).precision).toMatchObject({ phase: "start_committed", startAbs: 360 });
  });

  test("an activity wins over it; a press beside it draws at once", async () => {
    const s = setup({ gapAt, hit: (_x, y) => (y < 350 ? { id: 1, zone: "body" } : null) });
    expect((await s.step("activity", () => s.g.onPointerDown(s.ev(200, 300)))).calls).toContain("select 1");
    await s.step("cancel", () => s.g.onPointerCancel(s.ev(200, 300)));
    expect((await s.step("beside", () => s.g.onPointerDown(s.ev(300, 400)))).preview).not.toBeNull();
  });

  test("a cancelled press creates nothing", async () => {
    const s = setup({ gapAt });
    await s.step("down", () => s.g.onPointerDown(s.ev(200, 300)));
    await s.step("cancel", () => s.g.onPointerCancel(s.ev(200, 300)));
    expect((await s.step("up", () => s.g.onPointerUp(s.ev(200, 300)))).calls).toEqual([]);
  });

  test("hover: named once, a hand; gone over an activity, off it and off the canvas", async () => {
    const s = setup({ gapAt, hit: (_x, y) => (y > 500 ? { id: 1, zone: "body" } : null) });
    const on = await s.step("on it", () => s.g.onPointerMove(s.ev(200, 300)));
    expect([on.calls, s.g.hoverGap.value]).toEqual([["cursor gap", "invalidate"], "g"]);
    expect((await s.step("still", () => s.g.onPointerMove(s.ev(201, 301)))).calls).toEqual([]);
    expect((await s.step("activity", () => s.g.onPointerMove(s.ev(200, 550)))).calls).toEqual(["cursor body", "invalidate"]);
    expect(s.g.hoverGap.value).toBeNull();
    await s.step("on it", () => s.g.onPointerMove(s.ev(200, 300)));
    expect((await s.step("off it", () => s.g.onPointerMove(s.ev(300, 300)))).calls).toEqual(["cursor null", "invalidate"]);
    await s.step("on it", () => s.g.onPointerMove(s.ev(200, 300)));
    await s.step("leave", () => s.g.onPointerLeave());
    expect(s.g.hoverGap.value).toBeNull();
  });
});
