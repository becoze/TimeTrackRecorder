// A block stretched to whole grid squares (V3.2 T25 Q5b), driven like the browser drives it: a fake
// element whose height is its content or its min-height, a hand-run ResizeObserver and frames.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { effectScope, nextTick, ref, type EffectScope } from "vue";
import { useGridBlock } from "../../src/composables/useGridBlock";

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
function runFrames() {
  const due = frames;
  frames = new Map();
  for (const cb of due.values()) cb(0);
}

let observed: { cb: () => void; disconnected: boolean }[] = [];

function fakeBlock(content: number) {
  const node = {
    content,
    dataset: {} as Record<string, string>,
    style: { minHeight: "" },
    getBoundingClientRect: () => ({ height: Math.max(node.content, Number.parseFloat(node.style.minHeight) || 0) }),
  };
  return node;
}

let scope: EffectScope;

beforeEach(() => {
  frames = new Map();
  observed = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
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
  scope = effectScope();
});

afterEach(() => {
  scope.stop();
  vi.unstubAllGlobals();
});

async function mount(block: ReturnType<typeof fakeBlock>) {
  const el = ref<HTMLElement | null>(null);
  scope.run(() => useGridBlock(el));
  el.value = block as unknown as HTMLElement;
  await nextTick();
  return el;
}

test("on mount the block is marked and stretched to 16n − 8", async () => {
  const block = fakeBlock(52);
  await mount(block);
  expect(block.dataset.grid).toBe("block");
  expect(block.style.minHeight).toBe("56px");
});

test("content that grows is re-stretched on the next frame, not inside the observer", async () => {
  const block = fakeBlock(52);
  await mount(block);
  block.content = 60;
  observed[0].cb();
  expect(block.style.minHeight).toBe("56px");
  runFrames();
  expect(block.style.minHeight).toBe("72px");
});

test("content that shrinks gives the squares back", async () => {
  const block = fakeBlock(60);
  await mount(block);
  expect(block.style.minHeight).toBe("72px");
  block.content = 30;
  observed[0].cb();
  runFrames();
  expect(block.style.minHeight).toBe("40px");
});

test("re-measuring a stretched block never grows it", async () => {
  const block = fakeBlock(52);
  await mount(block);
  for (let i = 0; i < 3; i++) {
    observed[0].cb();
    runFrames();
  }
  expect(block.style.minHeight).toBe("56px");
});

test("stopping the component disconnects the observer and drops a pending frame", async () => {
  const block = fakeBlock(52);
  await mount(block);
  block.content = 60;
  observed[0].cb();
  scope.stop();
  runFrames();
  expect(observed[0].disconnected).toBe(true);
  expect(block.style.minHeight).toBe("56px");
});
