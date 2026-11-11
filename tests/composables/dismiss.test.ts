// One way to dismiss a floating thing (V3.4 T57; PopoverShell, DeleteButton): a pointer down
// outside it or Esc, both on the window in the capture phase; `stop` keeps Esc from going on.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { useDismiss } from "../../src/composables/useDismiss";

type Handler = (e: unknown) => void;
let on: Record<string, { fn: Handler; capture: unknown }>;
let off: string[];

const listener = (t: string, fn: Handler, capture: unknown) => (on[t] = { fn, capture });
const remover = (t: string) => off.push(t);

class FakeElement {
  constructor(readonly name: string) {}
}

beforeEach(() => {
  on = {};
  off = [];
  vi.stubGlobal("Element", FakeElement);
  vi.stubGlobal("document", { addEventListener: listener, removeEventListener: remover });
  vi.stubGlobal("window", { addEventListener: listener, removeEventListener: remover });
});

afterEach(() => vi.unstubAllGlobals());

function make(stop?: boolean) {
  const dismiss = vi.fn();
  const d = useDismiss({ inside: (t) => (t as unknown as FakeElement).name === "inside", dismiss, stop });
  d.listen(true);
  return { d, dismiss };
}

const key = (k: string) => ({ key: k, preventDefault: vi.fn(), stopPropagation: vi.fn() });

describe("dismissing", () => {
  test("listens in the capture phase and stops on request", () => {
    const { d } = make();
    expect(on.pointerdown.capture).toBe(true);
    expect(on.keydown.capture).toBe(true);
    d.listen(false);
    expect(off.sort()).toEqual(["keydown", "pointerdown"]);
  });

  test("a press outside dismisses; inside, or on no element, it does not", () => {
    const { dismiss } = make();
    on.pointerdown.fn({ target: new FakeElement("inside") });
    expect(dismiss).not.toHaveBeenCalled();
    on.pointerdown.fn({ target: new FakeElement("outside") });
    expect(dismiss).toHaveBeenCalledWith("pointer");
  });

  test("Esc dismisses and is used up; other keys pass", () => {
    const { dismiss } = make();
    const enter = key("Enter");
    on.keydown.fn(enter);
    expect(dismiss).not.toHaveBeenCalled();
    expect(enter.preventDefault).not.toHaveBeenCalled();
    const esc = key("Escape");
    on.keydown.fn(esc);
    expect(dismiss).toHaveBeenCalledWith("key");
    expect(esc.preventDefault).toHaveBeenCalled();
    expect(esc.stopPropagation).not.toHaveBeenCalled();
  });

  test("with `stop`, Esc goes no further", () => {
    make(true);
    const esc = key("Escape");
    on.keydown.fn(esc);
    expect(esc.stopPropagation).toHaveBeenCalled();
  });
});
