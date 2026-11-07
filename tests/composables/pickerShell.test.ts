// The field pickers' shell (V3.4 T53 Q12): the motion as CSS custom properties, instant or on
// springs; the shake; listening outside while open; Enter / Esc; focus back on the field.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { nextTick, ref } from "vue";

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
let elapsed = 0;
function runFrames(n: number, each?: () => void) {
  for (let i = 0; i < n && frames.size > 0; i++) {
    const due = frames;
    frames = new Map();
    elapsed += 16;
    for (const cb of due.values()) cb(performance.now() + elapsed);
    each?.();
  }
}

const inside = { id: "inside" };
const outside = { id: "outside" };
let listeners: Map<string, (e: Event) => void>;
let added: string[];
let removed: string[];

async function shell(reduceMotion: boolean) {
  vi.resetModules();
  const spring = await import("../../src/lib/timeline/spring");
  spring.setSettingsReduceMotion(reduceMotion);
  const { usePickerShell } = await import("../../src/composables/usePickerShell");
  const close = vi.fn();
  const focus = vi.fn();
  const root = ref({ contains: (n: unknown) => n === inside } as unknown as HTMLElement);
  const hit = ref({ focus } as unknown as HTMLElement);
  const s = usePickerShell({ root, hit, fields: ["day", "year"] as const, close });
  return { s, close, focus };
}

const key = (k: string) => ({ key: k, preventDefault: vi.fn(), stopPropagation: vi.fn() }) as unknown as KeyboardEvent;

beforeEach(() => {
  frames = new Map();
  listeners = new Map();
  added = [];
  removed = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("document", {
    addEventListener: (type: string, fn: (e: Event) => void) => {
      added.push(type);
      listeners.set(type, fn);
    },
    removeEventListener: (type: string) => {
      removed.push(type);
      listeners.delete(type);
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("motion", () => {
  test("with reduced motion each look is instant, and CSS motion is off", async () => {
    const { s } = await shell(true);
    s.moveTo("type");
    expect(s.style.value).toMatchObject({ "--wide": "1", "--split": "1", "--grow": "0", "--sway": "0px" });
    expect(s.style.value).toMatchObject({ "--icon-morph-ms": "0ms", "--picker-pop-ms": "0ms" });
    s.moveTo("open");
    expect(s.style.value).toMatchObject({ "--wide": "1", "--split": "0", "--grow": "1" });
    s.moveTo("rest");
    expect(s.style.value).toMatchObject({ "--wide": "0", "--split": "0", "--grow": "0" });
  });

  test("with motion it springs there, the digits leaning while the segments part", async () => {
    const { s } = await shell(false);
    expect(s.style.value["--picker-pop-ms"]).not.toBe("0ms");
    s.moveTo("type");
    expect(s.motion.split).toBe(0);
    let lean = 0;
    runFrames(500, () => (lean = Math.max(lean, Math.abs(s.motion.sway))));
    expect(lean).toBeGreaterThan(0);
    expect(lean).toBeLessThanOrEqual(3);
    expect([s.motion.wide, s.motion.split, s.motion.grow, s.motion.sway]).toEqual([1, 1, 0, 0]);
  });

  test("a shake jolts one segment and springs back; reduced motion skips it", async () => {
    const moving = await shell(false);
    moving.s.shake("day");
    runFrames(1);
    expect(moving.s.style.value["--shake-day"]).not.toBe("0px");
    expect(moving.s.style.value["--shake-year"]).toBe("0px");
    runFrames(500);
    expect(moving.s.style.value["--shake-day"]).toBe("0px");
    const still = await shell(true);
    still.s.shake("day");
    expect(frames.size).toBe(0);
    expect(still.s.style.value["--shake-day"]).toBe("0px");
  });

  test("stop ends a running move", async () => {
    const { s } = await shell(false);
    s.moveTo("open");
    s.stop();
    runFrames(500);
    expect(s.motion.grow).toBe(0);
  });
});

describe("open and closed", () => {
  test("while open, a click or focus outside confirms; inside does nothing", async () => {
    const { s, close } = await shell(true);
    s.begin();
    expect(added).toEqual(["pointerdown", "focusin"]);
    listeners.get("pointerdown")!({ target: inside } as unknown as Event);
    expect(close).not.toHaveBeenCalled();
    listeners.get("focusin")!({ target: outside } as unknown as Event);
    expect(close).toHaveBeenCalledWith("confirm", false);
  });

  test("closing stops listening, folds back to Rest and refocuses the field when asked", async () => {
    const { s, focus } = await shell(true);
    s.begin();
    s.moveTo("open");
    s.end(false);
    expect(removed).toEqual(["pointerdown", "focusin"]);
    expect(s.style.value["--grow"]).toBe("0");
    await nextTick();
    expect(focus).not.toHaveBeenCalled();
    s.end(true);
    await nextTick();
    expect(focus).toHaveBeenCalledOnce();
  });

  test("Enter confirms, Esc cancels and goes no further; other keys pass", async () => {
    const { s, close } = await shell(true);
    const esc = key("Escape");
    expect(s.onKey(esc)).toBe(true);
    expect(esc.stopPropagation).toHaveBeenCalled();
    expect(close).toHaveBeenLastCalledWith("cancel", true);
    expect(s.onKey(key("Enter"))).toBe(true);
    expect(close).toHaveBeenLastCalledWith("confirm", true);
    expect(s.onKey(key("ArrowUp"))).toBe(false);
    expect(close).toHaveBeenCalledTimes(2);
  });
});

describe("what can be seen of a picker", () => {
  const rect = { top: 40, bottom: 600, left: 10, right: 330 };
  const el = (overflowY: string, parent: unknown = null) => ({ overflowY, parentElement: parent, getBoundingClientRect: () => rect });

  test("is the nearest box that clips it", async () => {
    vi.stubGlobal("getComputedStyle", (e: { overflowY: string }) => ({ overflowY: e.overflowY }));
    const { clippingArea } = await import("../../src/composables/usePickerShell");
    const pane = el("auto");
    const field = el("visible", el("visible", pane));
    expect(clippingArea(field as unknown as HTMLElement)).toBe(rect);
  });

  test("is the window when nothing clips it", async () => {
    vi.stubGlobal("getComputedStyle", () => ({ overflowY: "visible" }));
    vi.stubGlobal("window", { innerHeight: 800, innerWidth: 1280 });
    const { clippingArea } = await import("../../src/composables/usePickerShell");
    expect(clippingArea(el("visible", el("visible")) as unknown as HTMLElement)).toEqual({ top: 0, bottom: 800, left: 0, right: 1280 });
  });
});
