// Toolbar actions reaching a canvas (V3.4 T66, T67; contract CP-35, CP-36): the Sort and Curve buttons sit
// in Home's toolbar (app/AppShell.vue) and the sandbox header, outside the canvas they act on. Each canvas
// registers its runner under its history key while mounted; a button runs a style by that key. Each
// button remembers the style last run, machine-local, shared by Home and the sandbox (T67 Q18, Q20).
// A canvas's Sort preview (Q23, CP-37) is kept here too, so the switch shows it; a run, or the canvas
// leaving, ends it.
import { reactive } from "vue";
import { parseStyle, type StyleId, type StyleKind } from "../lib/timeline/canvasStyles";
import { useSetting } from "./useSetting";

/** What a canvas does for the buttons: run a style, and show one without saving it (or stop). */
export interface StyleRunner {
  run: (id: StyleId) => void;
  preview: (id: StyleId | null) => void;
}

const runners = new Map<string, StyleRunner>();
const previews = reactive(new Map<string, StyleId>());

/** A canvas's runner, under its history key; returns the unregister, which ends its preview. */
export function registerStyles(key: string, runner: StyleRunner): () => void {
  runners.set(key, runner);
  return () => {
    if (runners.get(key) !== runner) return;
    runners.delete(key);
    previews.delete(key);
  };
}

/** Runs a style on the canvas under `key`, when one is mounted; a preview ends first (Q31). */
export function runStyle(key: string, id: StyleId): void {
  previews.delete(key);
  runners.get(key)?.run(id);
}

/** The style previewed on the canvas under `key`, or null. */
export function previewOf(key: string): StyleId | null {
  return previews.get(key) ?? null;
}

/** Shows `id` on the canvas under `key` without saving it, or ends the preview (null). */
export function setStylePreview(key: string, id: StyleId | null): void {
  const runner = runners.get(key);
  if (!runner) return;
  if (id == null) previews.delete(key);
  else previews.set(key, id);
  runner.preview(id);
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
