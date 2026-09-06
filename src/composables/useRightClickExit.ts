import { ref, type Ref } from "vue";
import { getSetting, setSetting } from "../lib/db/settings";

/** Desktop Settings: right-click back / exit on Home. Default on. */
export const RIGHT_CLICK_EXIT_KEY = "right_click_exit";

export interface RightClickExitStore {
  /** Persisted toggle (default on). */
  rightClickExit: Ref<boolean>;
  loaded: Ref<boolean>;
  load: () => Promise<void>;
  setRightClickExit: (on: boolean) => Promise<void>;
}

let singleton: RightClickExitStore | null = null;

function parseOnDefault(raw: string | null | undefined): boolean {
  if (raw == null || raw === "") return true;
  if (raw === "off" || raw === "false" || raw === "0") return false;
  return true;
}

function createStore(): RightClickExitStore {
  const rightClickExit = ref(true);
  const loaded = ref(false);

  async function load() {
    try {
      const raw = await getSetting(RIGHT_CLICK_EXIT_KEY);
      rightClickExit.value = parseOnDefault(raw);
    } catch (e) {
      console.error("Failed to load right_click_exit", e);
      rightClickExit.value = true;
    } finally {
      loaded.value = true;
    }
  }

  async function setRightClickExit(on: boolean) {
    rightClickExit.value = on;
    try {
      await setSetting(RIGHT_CLICK_EXIT_KEY, on ? "on" : "off");
    } catch (e) {
      console.error("Failed to save right_click_exit", e);
    }
  }

  return {
    rightClickExit,
    loaded,
    load,
    setRightClickExit,
  };
}

export function useRightClickExit(): RightClickExitStore {
  if (!singleton) {
    singleton = createStore();
  }
  return singleton;
}
