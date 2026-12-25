import { pomodoroSetting } from "./composables/pomodoroSetting";
import { lastCollection } from "./views/library/collection";
import { createApp } from "vue";
import App from "./App.vue";
import { router } from "./app/router";
import { initDb } from "./lib/db/client";
import { useReduceMotion } from "./composables/useReduceMotion";
import { useRightClickExit } from "./composables/useRightClickExit";
import { useCreateMethod } from "./composables/useCreateMethod";
import { useGroupCreateMethod } from "./composables/useGroupCreateMethod";
import { useCorners } from "./composables/useCorners";
import { useClockSkin } from "./composables/useClockSkin";
import { useGapLimit } from "./composables/useGapLimit";
import { useTrackingCalendars } from "./composables/useTrackingCalendars";
import { useLastStyle } from "./composables/canvasStyles";
import { placeUnplacedLines } from "./composables/linePlacement";
import { endSession, mayClose } from "./composables/positionSession";
import { onCloseRequest } from "./lib/desktop/windowClose";
import "./styles/tokens.css";
import "./styles/base.css";

async function boot() {
  try {
    await initDb();
    // Every setting once, before first paint (springs, right-click exit, create methods, corners, the gap ghosts' limit, the Sort and Curve buttons' styles).
    await Promise.all([
      useReduceMotion().load(),
      useRightClickExit().load(),
      useCreateMethod().load(),
      useGroupCreateMethod().load(),
      useCorners().load(),
      lastCollection.load(),
      pomodoroSetting.load(),
      useClockSkin().load(),
      useGapLimit().load(),
      useLastStyle("sort").load(),
      useLastStyle("curve").load(),
      useTrackingCalendars().load(),
    ]);
    // Station columns (V3.4 T62): the first open after the upgrade places every activity where it
    // showed. Not fatal: an unplaced row still draws (the canvas packs it) and is placed next time.
    await placeUnplacedLines().catch((e: unknown) => console.error("Placing lines failed", e));
  } catch (error) {
    console.error("Failed to initialize database", error);
    const message = error instanceof Error ? error.message : String(error);
    document.body.innerHTML = `<pre style="padding:1rem;font-family:monospace;white-space:pre-wrap">Database init failed:\n${message}</pre>`;
    throw error;
  }

  createApp(App).use(router).mount("#app");
  // Held canvas moves save when the user leaves the window, and before it closes (V3.4 T68 Q6, Q7).
  window.addEventListener("blur", () => void endSession());
  onCloseRequest(mayClose);
  // Grid overlay, Ctrl+Shift+G (V3.2 T25), toast preview, Ctrl+Shift+T (V3.2 T50), and the looks
  // page, Ctrl+Shift+L (V3.4 T59); dropped from the production build.
  if (import.meta.env.DEV) {
    void import("./app/gridOverlay").then((m) => m.installGridOverlay());
    void import("./app/toastPreview").then((m) => m.installToastPreview());
    void import("./app/looksShortcut").then((m) => m.installLooksShortcut());
  }
}

boot();
