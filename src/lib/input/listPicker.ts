// The list picker's rules (V3.4 T56; ui/ListPicker.vue): how tall the open box grows, which row a
// key opens on or moves to, keeping that row in view, and type-ahead. Rows are indices 0…count-1;
// -1 is no highlighted row.

/** A row is 32px, the field's height (Q6). */
export const LIST_ROW_PX = 32;
/** The box shows at most six rows, then scrolls (Q6). */
const LIST_MAX_ROWS = 6;
/** Type-ahead forgets what was typed after half a second without a key (Q9). */
export const TYPE_AHEAD_RESET_MS = 500;

/** The rows on show at once. */
export function visibleRows(count: number): number {
  return Math.min(Math.max(count, 0), LIST_MAX_ROWS);
}

/** The keys that open a closed picker, and on which row (Q7); null for any other key. */
export function openIndex(key: string, count: number): number | null {
  if (count <= 0) return null;
  if (key === "ArrowUp") return count - 1;
  if (key === "ArrowDown" || key === "Enter" || key === " ") return 0;
  return null;
}

/** ↑ / ↓ one row, stopping at the ends; Home / End (Q7). Null for any other key. */
export function stepIndex(index: number, key: string, count: number): number | null {
  if (count <= 0) return null;
  const last = count - 1;
  switch (key) {
    case "ArrowDown":
      return index < 0 ? 0 : Math.min(index + 1, last);
    case "ArrowUp":
      return index < 0 ? last : Math.max(index - 1, 0);
    case "Home":
      return 0;
    case "End":
      return last;
    default:
      return null;
  }
}

/** The scroll offset that shows row `index` whole, moving as little as it can. */
export function keepInView(index: number, scrollTop: number, viewRows: number): number {
  if (index < 0) return scrollTop;
  const top = index * LIST_ROW_PX;
  const bottom = top + LIST_ROW_PX;
  const view = viewRows * LIST_ROW_PX;
  if (top < scrollTop) return top;
  if (bottom > scrollTop + view) return bottom - view;
  return scrollTop;
}

/** What has been typed and when the last key came. */
export interface TypeAhead {
  text: string;
  at: number;
}

export const TYPE_AHEAD_IDLE: TypeAhead = { text: "", at: -Infinity };

/** A key that types (one character, no Ctrl, Alt or Meta). */
export function isTypeKey(e: { key: string; ctrlKey: boolean; altKey: boolean; metaKey: boolean }): boolean {
  return e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey;
}

function firstFrom(labels: readonly string[], needle: string, start: number): number | null {
  const n = labels.length;
  for (let k = 0; k < n; k++) {
    const i = (((start + k) % n) + n) % n;
    if (labels[i].trim().toLowerCase().startsWith(needle)) return i;
  }
  return null;
}

/**
 * Type-ahead (Q9): the typed text, case-insensitive, finds the first label starting with it,
 * searching on from the highlighted row and wrapping round. A first letter, or the same letter
 * again, looks past the highlighted row, so repeats cycle through the matches; a longer text may
 * stay on it. A leading space types nothing. `index` is null when nothing matches (the highlight
 * stays).
 */
export function typeAhead(
  state: TypeAhead,
  key: string,
  now: number,
  labels: readonly string[],
  current: number,
): { state: TypeAhead; index: number | null } {
  const kept = now - state.at > TYPE_AHEAD_RESET_MS ? "" : state.text;
  if (kept === "" && key.trim() === "") return { state: TYPE_AHEAD_IDLE, index: null };
  const text = kept + key.toLowerCase();
  const next = { text, at: now };
  const repeat = [...text].every((c) => c === text[0]);
  const needle = repeat ? text[0] : text;
  const start = repeat ? current + 1 : Math.max(current, 0);
  return { state: next, index: firstFrom(labels, needle, start) };
}
