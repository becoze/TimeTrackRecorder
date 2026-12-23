import { setCanvasPaper } from "./font";

/** Canvas colour → design token. Colours come only from tokens (V3.3 T41, CQ-3.7). */
export const CANVAS_TOKENS = {
  bg: "--color-bg",
  surface: "--color-surface",
  border: "--color-border",
  text: "--color-text",
  muted: "--color-text-muted",
  accent: "--color-accent",
  select: "--timeline-select",
  now: "--timeline-now",
  ghost: "--timeline-ghost",
  axisBg: "--timeline-axis-bg",
  preview: "--timeline-preview",
  shadow: "--timeline-shadow",
} as const;

export type CanvasColours = Record<keyof typeof CANVAS_TOKENS, string>;

/**
 * Read every canvas colour from the root's computed tokens. Null while any token is still
 * empty (styles not applied yet): the caller reads again on the next frame. No hex fallbacks.
 */
export function readCanvasColours(): CanvasColours | null {
  const style = getComputedStyle(document.documentElement);
  const colours = {} as CanvasColours;
  for (const [key, token] of Object.entries(CANVAS_TOKENS)) {
    const value = style.getPropertyValue(token).trim();
    if (!value) return null;
    colours[key as keyof CanvasColours] = value;
  }
  setCanvasPaper(colours.surface);
  return colours;
}
