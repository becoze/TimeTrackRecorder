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
