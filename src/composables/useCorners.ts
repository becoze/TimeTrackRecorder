import { watch } from "vue";
import { useSetting } from "./useSetting";

const CORNERS_KEY = "corners";

export type Corners = "round" | "squircle";

/** The corner-mode toggle (Settings). */
export const CORNERS_OPTIONS: { value: Corners; label: string }[] = [
  { value: "round", label: "Round" },
  { value: "squircle", label: "Squircle" },
];

function parseCorners(raw: string | null): Corners {
  return raw === "squircle" ? "squircle" : "round";
}

/** Persisted Settings toggle (default round). */
const setting = useSetting<Corners>(CORNERS_KEY, parseCorners, String);
// The mode is an attribute on <html> that re-points the corner tokens (tokens.css); components never
// read it. Sync, so boot sets it before the first paint and a failed save puts it back at once.
watch(
  setting.value,
  (corners) => {
    document.documentElement.dataset.corners = corners;
  },
  { immediate: true, flush: "sync" },
);

export function useCorners() {
  return {
    corners: setting.value,
    load: setting.load,
    /** Saves; on failure the mode reverts and the error is thrown. */
    setCorners: setting.set,
  };
}
