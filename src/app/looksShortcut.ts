// Dev only (V3.4 T59 S1.6): Ctrl+Shift+L opens the looks page (/dev/looks), since the app's window
// has no address bar. main.ts loads it only in dev, so it never ships.
import { router } from "./router";

export function installLooksShortcut(): void {
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey && e.shiftKey && e.code === "KeyL")) return;
    e.preventDefault();
    void router.push({ name: "dev-looks" });
  });
}
