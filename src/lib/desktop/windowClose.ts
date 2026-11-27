// The window's close request (V3.4 T68 Q6): the window's ✕, Alt+F4 or the taskbar's Close waits
// for `mayClose`, then closes unless it said no. Tauri closes the window after the handler unless it
// was prevented (`core:window:allow-destroy`). Outside Tauri (captures in a browser) it does nothing.
import { getCurrentWindow } from "@tauri-apps/api/window";

export function onCloseRequest(mayClose: () => Promise<boolean>): void {
  try {
    getCurrentWindow()
      .onCloseRequested(async (event) => {
        // A guard that throws never keeps the window open.
        const ok = await mayClose().catch(() => true);
        if (!ok) event.preventDefault();
      })
      .catch((e: unknown) => console.error("Close hook failed", e));
  } catch (e) {
    console.error("Close hook unavailable", e);
  }
}
