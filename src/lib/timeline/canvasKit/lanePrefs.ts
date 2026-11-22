/**
 * The old per-device lane order (localStorage). Since V3.4 T62 columns live in the database; these
 * keys are read once, to place rows the way they showed, then deleted.
 */
/** Home canvas lanes by activity uuid. */
export const HOME_LANES_KEY = "ttr.v21.lanePrefs";
/** Group sandbox lanes by member uuid. */
export const GROUP_LANES_KEY = "ttr.v31.groupLanePrefs";

export function loadLanePrefs(key: string): Map<string, number> {
  const map = new Map<string, number>();
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return map;
    const obj = JSON.parse(raw) as Record<string, number>;
    for (const [uuid, lane] of Object.entries(obj)) {
      if (typeof lane === "number" && lane >= 0) {
        map.set(uuid, Math.floor(lane));
      }
    }
  } catch {
    /* ignore */
  }
  return map;
}

/** Deletes both keys once their order is in the database (V3.4 T62). */
export function clearLanePrefs(): void {
  try {
    localStorage.removeItem(HOME_LANES_KEY);
    localStorage.removeItem(GROUP_LANES_KEY);
  } catch {
    /* ignore */
  }
}
