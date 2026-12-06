// Rows that start or stop being live on a canvas (V3.4 T70 Q14), told by the stores' writes so the
// canvas under that history key can play them in or out: a delete, an Insert plan or a new member, an
// undo or redo of either. A drawn row never comes here (it grows from where it was drawn, Q14b), nor a
// load, an import or a group switch: those are not a row entering or leaving.

export interface PresenceChange {
  entered: number[];
  left: number[];
}

type Listener = (change: PresenceChange) => void;

const listeners = new Map<string, Set<Listener>>();

/** Listens for the canvas under `key` (its history key); returns the unsubscribe. */
export function onRowPresence(key: string, fn: Listener): () => void {
  let set = listeners.get(key);
  if (!set) {
    set = new Set();
    listeners.set(key, set);
  }
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

/** A store's write made rows enter or leave the canvas under `key`. */
export function announcePresence(key: string, change: Partial<PresenceChange>): void {
  const entered = change.entered ?? [];
  const left = change.left ?? [];
  if (entered.length + left.length === 0) return;
  for (const fn of listeners.get(key) ?? []) fn({ entered, left });
}
