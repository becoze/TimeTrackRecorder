// Toolbar actions reaching a canvas (V3.4 T66, contract CP-35): the Sort button sits in Home's toolbar
// (app/AppShell.vue) and the sandbox header, outside the canvas it acts on. Each canvas registers its
// Sort under its history key while mounted; the button runs it by that key.

/** "This day" (the focused day) or "On screen" (every activity with a part in view). */
export type SortScope = "day" | "screen";

const sorters = new Map<string, (scope: SortScope) => void>();

/** A canvas's Sort, under its history key; returns the unregister. */
export function registerSort(key: string, sort: (scope: SortScope) => void): () => void {
  sorters.set(key, sort);
  return () => {
    if (sorters.get(key) === sort) sorters.delete(key);
  };
}

/** Runs the Sort of the canvas under `key`, when one is mounted. */
export function runSort(key: string, scope: SortScope): void {
  sorters.get(key)?.(scope);
}
