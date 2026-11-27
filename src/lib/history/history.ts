// The undo history of one canvas (V3.4 T63): a capped list of steps with a cursor. Plain data, no
// I/O: what a step holds and how it is written back is the caller's (`step.ts`, `useCanvasHistory`).
// Our own small core on the command pattern (design record Q27j); every function returns a new state.

export interface HistoryEntry<T> {
  /** Unique within its history; the panel keys rows and skip notes by it. */
  id: number;
  value: T;
  /** Steps with the same key merge while their burst is open (T63 Q5). */
  mergeKey: string | null;
}

export interface HistoryState<T> {
  cap: number;
  /** Oldest first. */
  entries: readonly HistoryEntry<T>[];
  /** How many entries are applied: 0 is "Start", `entries.length` the newest. */
  cursor: number;
  /** The newest entry is an open burst: a step with its key merges into it. */
  burstOpen: boolean;
  nextId: number;
}

export function emptyHistory<T>(cap: number): HistoryState<T> {
  return { cap, entries: [], cursor: 0, burstOpen: false, nextId: 1 };
}

/**
 * Records a step: the steps ahead of the cursor go; a step whose key matches the open burst merges
 * into it (`merge(older, newer)`); past the cap, the oldest step goes and "Start" moves up.
 */
export function record<T>(
  h: HistoryState<T>,
  value: T,
  mergeKey: string | null,
  merge: (older: T, newer: T) => T,
): HistoryState<T> {
  const kept = h.entries.slice(0, h.cursor);
  const last = kept[kept.length - 1];
  if (mergeKey != null && h.burstOpen && h.cursor === h.entries.length && last?.mergeKey === mergeKey) {
    const merged = { ...last, value: merge(last.value, value) };
    return { ...h, entries: [...kept.slice(0, -1), merged] };
  }
  const entries = [...kept, { id: h.nextId, value, mergeKey }];
  const drop = Math.max(0, entries.length - h.cap);
  return {
    ...h,
    entries: entries.slice(drop),
    cursor: entries.length - drop,
    burstOpen: mergeKey != null,
    nextId: h.nextId + 1,
  };
}

export function closeBurst<T>(h: HistoryState<T>): HistoryState<T> {
  return h.burstOpen ? { ...h, burstOpen: false } : h;
}

export function canUndo<T>(h: HistoryState<T>): boolean {
  return h.cursor > 0;
}

export function canRedo<T>(h: HistoryState<T>): boolean {
  return h.cursor < h.entries.length;
}

/** The entry an undo would undo, or a redo redo. */
export function undoEntry<T>(h: HistoryState<T>): HistoryEntry<T> | null {
  return h.entries[h.cursor - 1] ?? null;
}

export function redoEntry<T>(h: HistoryState<T>): HistoryEntry<T> | null {
  return h.entries[h.cursor] ?? null;
}

export interface HistoryPath<T> {
  direction: "undo" | "redo";
  /** In the order they are applied: an undo walks back from the newest. */
  entries: HistoryEntry<T>[];
}

/** The entries between the cursor and `target` (0 … length), in apply order. */
export function pathTo<T>(h: HistoryState<T>, target: number): HistoryPath<T> {
  const to = clampCursor(h, target);
  if (to < h.cursor) return { direction: "undo", entries: h.entries.slice(to, h.cursor).reverse() };
  return { direction: "redo", entries: h.entries.slice(h.cursor, to) };
}

/** Moves the cursor (an undo, a redo or a jump); any burst closes. */
export function moveCursor<T>(h: HistoryState<T>, target: number): HistoryState<T> {
  return { ...h, cursor: clampCursor(h, target), burstOpen: false };
}

/**
 * Removes entries that no longer stand for anything (a draw whose row was silently discarded,
 * T63 Q3; a position session that failed or moved nothing, T68 Q8, Q9); the cursor stays on the
 * same applied entries.
 */
export function forget<T>(h: HistoryState<T>, gone: (value: T, entry: HistoryEntry<T>) => boolean): HistoryState<T> {
  const applied = h.entries.slice(0, h.cursor).filter((e) => !gone(e.value, e));
  const ahead = h.entries.slice(h.cursor).filter((e) => !gone(e.value, e));
  if (applied.length + ahead.length === h.entries.length) return h;
  const last = h.entries[h.entries.length - 1];
  const lastGone = last != null && gone(last.value, last);
  return {
    ...h,
    entries: [...applied, ...ahead],
    cursor: applied.length,
    burstOpen: h.burstOpen && !lastGone,
  };
}

function clampCursor<T>(h: HistoryState<T>, target: number): number {
  return Math.max(0, Math.min(h.entries.length, Math.round(target)));
}
