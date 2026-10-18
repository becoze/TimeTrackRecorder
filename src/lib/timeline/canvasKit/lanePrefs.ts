/** Home canvas lanes by activity uuid (localStorage; the value is kept so saved prefs survive). */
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

export function saveLanePrefs(key: string, byUuid: Map<string, number>): void {
  try {
    const obj: Record<string, number> = {};
    for (const [uuid, lane] of byUuid) {
      obj[uuid] = lane;
    }
    localStorage.setItem(key, JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}

export function syncLanePrefsById(
  byUuid: Map<string, number>,
  rows: { id: number; uuid: string }[],
): Map<number, number> {
  const byId = new Map<number, number>();
  for (const row of rows) {
    const pref = byUuid.get(row.uuid);
    if (pref != null) byId.set(row.id, pref);
  }
  return byId;
}

/**
 * Insert group: each new Home activity takes its member's sandbox lane.
 * Returns the lane given to each new activity uuid (null when the member had none).
 */
export function copyGroupLanes(
  pairs: { memberUuid: string; activityUuid: string }[],
): Map<string, number | null> {
  const groupLanes = loadLanePrefs(GROUP_LANES_KEY);
  const homeLanes = loadLanePrefs(HOME_LANES_KEY);
  const given = new Map<string, number | null>();
  for (const { memberUuid, activityUuid } of pairs) {
    const lane = groupLanes.get(memberUuid) ?? null;
    if (lane != null) homeLanes.set(activityUuid, lane);
    given.set(activityUuid, lane);
  }
  saveLanePrefs(HOME_LANES_KEY, homeLanes);
  return given;
}
