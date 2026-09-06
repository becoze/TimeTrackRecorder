import { createApp } from "vue";
import App from "./App.vue";
import { router } from "./app/router";
import { initDb } from "./lib/db/client";
import { useReduceMotion } from "./composables/useReduceMotion";
import { useRightClickExit } from "./composables/useRightClickExit";
import "./styles/tokens.css";
import "./styles/base.css";

async function boot() {
  try {
    await initDb();
  } catch (error) {
    console.error("Failed to initialize database", error);
    const message = error instanceof Error ? error.message : String(error);
    document.body.innerHTML = `<pre style="padding:1rem;font-family:monospace;white-space:pre-wrap">Database init failed:\n${message}</pre>`;
    throw error;
  }

  // T13: Settings reduce-motion before first paint so springs / rail skip correctly.
  try {
    await useReduceMotion().load();
  } catch (e) {
    console.error("Failed to load reduce_animation", e);
  }

  // T11: right-click exit before Home mounts (default on).
  try {
    await useRightClickExit().load();
  } catch (e) {
    console.error("Failed to load right_click_exit", e);
  }

  createApp(App).use(router).mount("#app");
}

boot();
