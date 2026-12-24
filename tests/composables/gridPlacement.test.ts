// Elements on the grid (V3.2 T25), driven like the browser drives them: fake elements whose size is
// their content or their min-size, a hand-run ResizeObserver, frames and window resizes.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { DirectiveBinding } from "vue";
import { gridOrigin, libraryPanelTop, vGridAnchor, vGridBlock, type GridAnchor } from "../../src/composables/gridPlacement";

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
function runFrames() {
  const due = frames;
  frames = new Map();
  for (const cb of due.values()) cb(0);
}

let observed: { cb: () => void; disconnected: boolean }[] = [];
let resizeListeners: (() => void)[] = [];

type Fake = {
  content: { width: number; height: number };
  at: { left: number; top: number };
  overflow: string;
  scrollTop: number;
  dataset: Record<string, string>;
  style: { minHeight: string; width: string; left: string; top: string; setProperty: ReturnType<typeof vi.fn> };
  parentElement: Fake | null;
  offsetParent: Fake | null;
  clientLeft: number;
  clientTop: number;
  scrollLeft: number;
  getBoundingClientRect: () => { left: number; top: number; right: number; bottom: number; width: number; height: number };
};

function fake(content: { width: number; height: number }, at = { left: 0, top: 0 }, parent: Fake | null = null): Fake {
  const el: Fake = {
    content,
    at,
    overflow: "visible",
    scrollTop: 0,
    dataset: {},
    style: { minHeight: "", width: "", left: "", top: "", setProperty: vi.fn() },
    parentElement: parent,
    offsetParent: parent,
    clientLeft: 0,
    clientTop: 0,
    scrollLeft: 0,
    getBoundingClientRect: () => {
      const width = Number.parseFloat(el.style.width) || el.content.width;
      const height = Math.max(el.content.height, Number.parseFloat(el.style.minHeight) || 0);
      const left = el.at.left;
      const top = el.at.top;
      return { left, top, right: left + width, bottom: top + height, width, height };
    },
  };
  return el;
}

const binding = <T>(value: T, oldValue: T | null = null) => ({ value, oldValue }) as DirectiveBinding<T>;
const asEl = (f: Fake) => f as unknown as HTMLElement;

beforeEach(() => {
  frames = new Map();
  observed = [];
  resizeListeners = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.stubGlobal("getComputedStyle", (el: Fake) => ({ overflowX: el.overflow, overflowY: el.overflow }));
  vi.stubGlobal("window", {
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener: (_: string, fn: () => void) => resizeListeners.push(fn),
    removeEventListener: (_: string, fn: () => void) => (resizeListeners = resizeListeners.filter((f) => f !== fn)),
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      entry: { cb: () => void; disconnected: boolean };
      constructor(cb: () => void) {
        this.entry = { cb, disconnected: false };
        observed.push(this.entry);
      }
      observe() {}
      disconnect() {
        this.entry.disconnected = true;
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("v-grid-block", () => {
  const mount = (block: Fake, gap?: number) => vGridBlock.mounted?.(asEl(block), binding(gap), null as never, null);

  test("on mount the block is marked and stretched to 16n − 8", () => {
    const block = fake({ width: 100, height: 52 });
    mount(block);
    expect(block.dataset.grid).toBe("block");
    expect(block.style.minHeight).toBe("56px");
  });

  test("a 16px gap after it: stretched to 16n − 16", () => {
    const block = fake({ width: 100, height: 52 });
    mount(block, 16);
    expect(block.style.minHeight).toBe("64px");
  });

  test("content that grows or shrinks is re-stretched on the next frame, not inside the observer", () => {
    const block = fake({ width: 100, height: 52 });
    mount(block);
    block.content.height = 60;
    observed[0].cb();
    expect(block.style.minHeight).toBe("56px");
    runFrames();
    expect(block.style.minHeight).toBe("72px");
    block.content.height = 30;
    observed[0].cb();
    runFrames();
    expect(block.style.minHeight).toBe("40px");
  });

  test("re-measuring a stretched block never grows it", () => {
    const block = fake({ width: 100, height: 52 });
    mount(block);
    for (let i = 0; i < 3; i++) {
      observed[0].cb();
      runFrames();
    }
    expect(block.style.minHeight).toBe("56px");
  });

  test("unmount disconnects the observer and drops a pending frame", () => {
    const block = fake({ width: 100, height: 52 });
    mount(block);
    block.content.height = 60;
    observed[0].cb();
    vGridBlock.unmounted?.(asEl(block), binding(undefined), null as never, null);
    runFrames();
    expect(observed[0].disconnected).toBe(true);
    expect(block.style.minHeight).toBe("56px");
  });
});

describe("v-grid-anchor", () => {
  // A button wrapper at (1100, 101), 90 × 24; the pop-up inside it is 270 × 150.
  const setup = (value: GridAnchor) => {
    const wrap = fake({ width: 90, height: 24 }, { left: 1100, top: 101 });
    const pop = fake({ width: 270, height: 150 }, { left: 0, top: 0 }, wrap);
    vGridAnchor.mounted?.(asEl(pop), binding(value), null as never, null);
    return { wrap, pop };
  };

  test("placed on the lines under its button, in the wrapper's coordinates, whole squares", () => {
    const { pop } = setup({ align: "end" });
    // Window: top 144, right 1200, width 256 → left 944; in the wrapper: (−156, 43).
    expect([pop.style.left, pop.style.top, pop.style.width, pop.style.minHeight]).toEqual(["-156px", "43px", "256px", "160px"]);
    expect(pop.dataset.grid).toBe("block");
  });

  test("the pop starts at the button edge even after it flips above the button", () => {
    const { wrap, pop } = setup({ align: "end" });
    expect(pop.style.setProperty).toHaveBeenCalledWith("--pop-origin", "201px top");
    wrap.at = { left: 1100, top: 720 };
    resizeListeners[0]();
    expect(pop.style.setProperty).toHaveBeenLastCalledWith("--pop-origin", "201px bottom");
  });

  test("mid pop (scaled to 85%), it is sized as it will rest: centred and fit to its content (V3.4 T67 Q33)", () => {
    vi.stubGlobal("getComputedStyle", () => ({ transform: "matrix(0.85, 0, 0, 0.85, 0, 0)" }));
    vi.stubGlobal(
      "DOMMatrixReadOnly",
      class {
        a = 0.85;
        b = 0;
        c = 0;
        d = 0.85;
      },
    );
    const wrap = fake({ width: 41, height: 24 }, { left: 1100, top: 101 });
    const pop = fake({ width: 229.5, height: 127.5 }, { left: 0, top: 0 }, wrap); // 270 × 150 at 85%
    vGridAnchor.mounted?.(asEl(pop), binding<GridAnchor>({ align: "centre", fit: true }), null as never, null);
    expect([pop.style.width, pop.style.minHeight]).toEqual(["272px", "152px"]); // 270 × 150 rounded up, not 240 × 128
  });

  test("a menu outside the scroller follows the clock card when Home resizes", () => {
    const page = fake({ width: 1280, height: 800 });
    const clock = fake({ width: 320, height: 464 }, { left: 944, top: 48 });
    const menu = fake({ width: 288, height: 416 }, { left: 0, top: 0 }, page);
    const opts = binding<GridAnchor>({ align: "centre", beside: asEl(clock) });
    vGridAnchor.mounted?.(asEl(menu), opts, null as never, null);
    expect([menu.style.left, menu.style.top]).toEqual(["640px", "64px"]);
    clock.at.left = 816;
    clock.content.height = 96;
    resizeListeners[0]();
    expect([menu.style.left, menu.style.top]).toEqual(["512px", "64px"]);
    vGridAnchor.unmounted?.(asEl(menu), opts, null as never, null);
  });

  test("a click point anchors it, framed by the wrapper", () => {
    const { pop } = setup({ align: "start", point: { x: 10, y: 5 } });
    // Point (1110, 106): left line 1104, top line 128.
    expect([pop.style.left, pop.style.top]).toEqual(["4px", "27px"]);
  });

  test("a window resize places it again; unmount stops listening", () => {
    const { wrap, pop } = setup({ align: "end" });
    wrap.at = { left: 1100, top: 125 };
    resizeListeners[0]();
    expect(pop.style.top).toBe("35px"); // 149 + 8 = 157 → 160, wrapper top 125
    vGridAnchor.unmounted?.(asEl(pop), binding({ align: "end" }), null as never, null);
    expect(resizeListeners).toEqual([]);
  });

  test("a new point places it again", () => {
    const { pop } = setup({ align: "start", point: { x: 10, y: 5 } });
    vGridAnchor.updated?.(asEl(pop), binding<GridAnchor>({ align: "start", point: { x: 10, y: 40 } }, { align: "start", point: { x: 10, y: 5 } }), null as never, null as never);
    expect(pop.style.top).toBe("59px"); // 141 + 8 = 149 → 160, wrapper top 101
  });
});

test("one element may carry both directives; each unmount stops only its own work", () => {
  const wrap = fake({ width: 90, height: 24 }, { left: 1100, top: 101 });
  const el = fake({ width: 270, height: 150 }, { left: 0, top: 0 }, wrap);
  vGridBlock.mounted?.(asEl(el), binding(undefined), null as never, null);
  vGridAnchor.mounted?.(asEl(el), binding<GridAnchor>({ align: "end" }), null as never, null);
  vGridBlock.unmounted?.(asEl(el), binding(undefined), null as never, null);
  expect([observed[0].disconnected, observed[1].disconnected, resizeListeners.length]).toEqual([true, false, 1]);
  vGridAnchor.unmounted?.(asEl(el), binding<GridAnchor>({ align: "end" }), null as never, null);
  expect([observed[1].disconnected, resizeListeners.length]).toEqual([true, 0]);
});

describe("libraryPanelTop", () => {
  test("the panel follows its row, clamps to the card, then rounds down on the scrolling page's grid", () => {
    const page = fake({ width: 800, height: 700 }, { left: 0, top: 48 });
    page.overflow = "auto";
    const body = fake({ width: 400, height: 400 }, { left: 0, top: 96 }, page);
    const list = fake({ width: 400, height: 156 }, { left: 0, top: 168 }, body);
    const row = fake({ width: 300, height: 32 });
    const scroll = Object.assign(list, { querySelector: (selector: string) => selector === ".open" ? row : null });
    const top = (rowTop: number, height = 160, selector: string | null = ".open") => {
      row.at.top = rowTop;
      return libraryPanelTop(asEl(body), asEl(scroll), selector, () => height);
    };

    expect(top(128)).toBe(0); // above the list
    expect(top(136)).toBe(32); // the bottom of the row touches the top edge
    expect(top(214)).toBe(112);
    expect(top(324)).toBe(224); // the top of the row touches the bottom edge
    expect(top(325)).toBe(240); // below the list
    expect(top(318, 280)).toBe(112); // room for a taller panel
    expect(top(260, 640)).toBe(0);
    page.scrollTop = 37;
    expect(top(214)).toBe(107);
    expect(top(214, 160, ".missing")).toBe(2);
    expect(top(214, 160, null)).toBe(2);
  });
});

describe("gridOrigin", () => {
  test("the window's corner when nothing scrolls; a scroller's content corner when one does", () => {
    const page = fake({ width: 1280, height: 752 }, { left: 0, top: 48 });
    const item = fake({ width: 10, height: 10 }, { left: 0, top: 0 }, page);
    expect(gridOrigin(asEl(item))).toEqual({ x: 0, y: 0 });
    page.overflow = "auto";
    page.scrollTop = 37;
    expect(gridOrigin(asEl(item))).toEqual({ x: 0, y: 11 });
  });
});
