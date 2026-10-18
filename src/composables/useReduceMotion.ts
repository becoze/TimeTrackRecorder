import { computed, ref, watch } from "vue";
import { useSetting } from "./useSetting";
import { setSettingsReduceMotion } from "../lib/timeline/spring";

export const REDUCE_ANIMATION_KEY = "reduce_animation";

function parseReduce(raw: string | null): boolean {
  return raw === "on" || raw === "true" || raw === "1";
}

/** Persisted Settings toggle (default off). */
const setting = useSetting(REDUCE_ANIMATION_KEY, parseReduce, (on) =>
  on ? "on" : "off",
);
// Springs read a plain flag; keep it in step on load, save and revert.
watch(setting.value, setSettingsReduceMotion, { immediate: true, flush: "sync" });

/** OS prefers-reduced-motion (reactive). */
const osReduce = ref(false);
/** Settings OR OS — for root class / UI hints. */
const effectiveReduce = computed(() => setting.value.value || osReduce.value);

/** Bind OS matchMedia listener; returns cleanup. */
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

export function useReduceMotion() {
  return {
    reduceMotion: setting.value,
    effectiveReduce,
    osReduce,
    load: setting.load,
    /** Saves; on failure the toggle reverts and the error is thrown. */
    setReduceMotion: setting.set,
    bindOsPreference,
  };
}
