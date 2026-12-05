// Toolbar actions reaching a canvas (V3.4 T66, T67; contract CP-35, CP-36): the Sort and Curve buttons sit
// in Home's toolbar (app/AppShell.vue) and the sandbox header, outside the canvas they act on. Each canvas
// registers its runner under its history key while mounted; a button runs a style by that key. Each
// button remembers the style last run, machine-local, shared by Home and the sandbox (T67 Q18, Q20).
import { parseStyle, type StyleId, type StyleKind } from "../lib/timeline/canvasStyles";
import { useSetting } from "./useSetting";

const runners = new Map<string, (id: StyleId) => void>();

/** A canvas's style runner, under its history key; returns the unregister. */
export function registerStyles(key: string, run: (id: StyleId) => void): () => void {
  runners.set(key, run);
  return () => {
    if (runners.get(key) === run) runners.delete(key);
  };
}

/** Runs a style on the canvas under `key`, when one is mounted. */
export function runStyle(key: string, id: StyleId): void {
  runners.get(key)?.(id);
}

/** A button's last style run (Q18, Q20), loaded in `main.ts`. */
export function useLastStyle(kind: StyleKind) {
  const setting = useSetting(
    `last_style_${kind}`,
    (raw) => parseStyle(kind, raw),
    (id) => id,
  );
  return { lastStyle: setting.value, load: setting.load, setLastStyle: setting.set };
}
