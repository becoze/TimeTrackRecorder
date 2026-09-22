import { createActivity, setActivityCategories } from "../db/activities";
import { getGroupById, listLiveMembers } from "../db/groups";
import { createPlanInstance } from "../db/planInstances";
import { loadLanePrefs, saveLanePrefs } from "./canvasKit/lanePrefs";
import { addMinutesIso, snapNowIso } from "./planMath";

const GROUP_LANE_KEY = "ttr.v31.groupLanePrefs";
const HOME_LANE_KEY = "ttr.v21.lanePrefs";

/** Copy a class onto Home at snapped now. Returns the activity id to select. */
export async function insertGroupOnHome(groupId: number): Promise<number> {
  const group = await getGroupById(groupId);
  if (!group || group.deleted_at) throw new Error("Group not found");
  const members = await listLiveMembers(groupId);
  if (members.length === 0) throw new Error("Group has no members");

  const origin = snapNowIso();
  const groupLanes = loadLanePrefs(GROUP_LANE_KEY);
  const homeLanes = loadLanePrefs(HOME_LANE_KEY);
  const created: {
    id: number;
    offset: number;
    sort: number;
    lane: number | null;
  }[] = [];

  for (const m of members) {
    const start = addMinutesIso(origin, m.offset_min);
    const end = addMinutesIso(start, m.duration_min);
    const ao = await createActivity({
      topic: m.topic,
      colour: m.colour,
      note: m.note,
      start_at: start,
      end_at: end,
    });
    if (m.category_ids.length > 0) {
      await setActivityCategories(ao.id, m.category_ids);
    }
    const lane = groupLanes.get(m.uuid) ?? null;
    if (lane != null) homeLanes.set(ao.uuid, lane);
    created.push({
      id: ao.id,
      offset: m.offset_min,
      sort: m.sort_order ?? m.id,
      lane,
    });
  }
  saveLanePrefs(HOME_LANE_KEY, homeLanes);

  await createPlanInstance({
    name: group.name,
    origin_at: origin,
    activityIds: created.map((c) => c.id),
  });

  const earliest = Math.min(...created.map((c) => c.offset));
  const atStart = created
    .filter((c) => c.offset === earliest)
    .sort(
      (a, b) =>
        (a.lane ?? Number.MAX_SAFE_INTEGER) -
          (b.lane ?? Number.MAX_SAFE_INTEGER) || a.sort - b.sort,
    );
  return atStart[0].id;
}
