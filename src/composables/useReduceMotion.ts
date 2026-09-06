import { computed, ref, type Ref, type ComputedRef } from "vue";
import { getSetting, setSetting } from "../lib/db/settings";
import { setSettingsReduceMotion } from "../lib/timeline/spring";

export const REDUCE_ANIMATION_KEY = "reduce_animation";

export interface ReduceMotionStore {
  /** Persisted Settings toggle (default off). */
  reduceMotion: Ref<boolean>;
  loaded: Ref<boolean>;
  /** Settings OR OS — for root class / UI hints. */
  effectiveReduce: ComputedRef<boolean>;
  /** OS prefers-reduced-motion (reactive). */
  osReduce: Ref<boolean>;
  load: () => Promise<void>;
  setReduceMotion: (on: boolean) => Promise<void>;
  /** Bind OS matchMedia listener; returns cleanup. */
  bindOsPreference: () => () => void;
}

let singleton: ReduceMotionStore | null = null;

function parseReduce(raw: string | null | undefined): boolean {
  return raw === "on" || raw === "true" || raw === "1";
}

function createStore(): ReduceMotionStore {
  const reduceMotion = ref(false);
  const loaded = ref(false);
  const osReduce = ref(false);

  const effectiveReduce = computed(
    () => reduceMotion.value || osReduce.value,
  );

  function syncSpringFlag() {
    setSettingsReduceMotion(reduceMotion.value);
  }

  async function load() {
    try {
      const raw = await getSetting(REDUCE_ANIMATION_KEY);
      reduceMotion.value = parseReduce(raw);
    } catch (e) {
      console.error("Failed to load reduce_animation", e);
      reduceMotion.value = false;
    } finally {
      syncSpringFlag();
      loaded.value = true;
    }
  }

  async function setReduceMotion(on: boolean) {
    reduceMotion.value = on;
    syncSpringFlag();
    try {
      await setSetting(REDUCE_ANIMATION_KEY, on ? "on" : "off");
    } catch (e) {
      console.error("Failed to save reduce_animation", e);
    }
  }

  function bindOsPreference(): () => void {
    if (typeof window === "undefined" || !window.matchMedia) {
      return () => {};
    }
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      osReduce.value = mq.matches;
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }

  return {
    reduceMotion,
    loaded,
    effectiveReduce,
    osReduce,
    load,
    setReduceMotion,
    bindOsPreference,
  };
}

export function useReduceMotion(): ReduceMotionStore {
  if (!singleton) {
    singleton = createStore();
  }
  return singleton;
}
