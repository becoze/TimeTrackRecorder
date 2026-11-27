// The window's close request (V3.4 T68 Q6): Tauri closes the window after the handler unless it was
// prevented. A test double for `@tauri-apps/api/window` plays a close request through the handler.
import { beforeEach, describe, expect, test, vi } from "vitest";

type CloseHandler = (event: { preventDefault: () => void }) => Promise<void>;

const tauriWindow = vi.hoisted(() => ({
  handler: null as CloseHandler | null,
  unavailable: false,
  refuse: false,
}));

vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => {
    if (tauriWindow.unavailable) throw new Error("not in Tauri");
    return {
      onCloseRequested: async (handler: CloseHandler) => {
        if (tauriWindow.refuse) throw new Error("no permission");
        tauriWindow.handler = handler;
        return () => {};
      },
    };
  },
}));

import { onCloseRequest } from "../../src/lib/desktop/windowClose";

/** A close request: true when the window would close. */
async function requestClose(): Promise<boolean> {
  let prevented = false;
  await tauriWindow.handler?.({ preventDefault: () => (prevented = true) });
  return !prevented;
}

beforeEach(() => {
  tauriWindow.handler = null;
  tauriWindow.unavailable = false;
  tauriWindow.refuse = false;
});

describe("onCloseRequest", () => {
  test("closes when the guard says yes, stays open when it says no", async () => {
    let answer = true;
    onCloseRequest(async () => answer);
    await Promise.resolve();
    expect(await requestClose()).toBe(true);
    answer = false;
    expect(await requestClose()).toBe(false);
  });

  test("a guard that throws never keeps the window open", async () => {
    onCloseRequest(() => Promise.reject(new Error("boom")));
    await Promise.resolve();
    expect(await requestClose()).toBe(true);
  });

  test("a hook Tauri refuses is logged, not thrown", async () => {
    tauriWindow.refuse = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    onCloseRequest(async () => true);
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toHaveBeenCalledWith("Close hook failed", expect.any(Error));
    log.mockRestore();
  });

  test("outside Tauri it does nothing", () => {
    tauriWindow.unavailable = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => onCloseRequest(async () => true)).not.toThrow();
    expect(log).toHaveBeenCalledWith("Close hook unavailable", expect.any(Error));
    log.mockRestore();
  });
});
