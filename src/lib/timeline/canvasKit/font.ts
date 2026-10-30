// Canvas text and holes follow the CSS tokens, so CSS and canvas cannot drift.
// Tokens are read once; they do not change at run time.

let family: string | null = null;
let paper: string | null = null;

function readToken(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** `ctx.font` value in the UI face (--font-sans). Sizes follow blueprint §4. */
export function canvasFont(size: number, weight: 400 | 700 = 400): string {
  family ??= readToken("--font-sans") || '"Inter", system-ui, sans-serif';
  return `${weight} ${size}px ${family}`;
}

/**
 * Surface the canvas sits on (Paper): station / diamond holes, junction centres and halftone, outlines.
 * The hex fallback covers a read before styles apply (colours.ts retries instead; merging the two is an MF row).
 */
export function canvasPaper(): string {
  paper ??= readToken("--color-surface") || "#f4f1ea";
  return paper;
}
