import { activityWriteStatements } from "../db/activities";
import { runBatch } from "../db/batch";
import { getGroupById, listLiveMembers } from "../db/groups";
import { planWriteStatements } from "../db/planInstances";
import { loadLanePrefs, saveLanePrefs } from "./canvasKit/lanePrefs";
import { addMinutesIso, snapNowIso } from "./planMath";

const GROUP_LANE_KEY = "ttr.v31.groupLanePrefs";
const HOME_LANE_KEY = "ttr.v21.lanePrefs";

/**
 * Copy a class onto Home at snapped now: its activities (with tags) and the plan
 * linking them, in one transaction. Returns the uuid of the activity to select.
 */
export async function insertGroupOnHome(groupId: number): Promise<string> {
  const group = await getGroupById(groupId);
  if (!group || group.deleted_at) throw new Error("Group not found");
  const members = await listLiveMembers(groupId);
  if (members.length === 0) throw new Error("Group has no members");

  const origin = snapNowIso();
  const now = new Date().toISOString();
  const created = members.map((m) => {
    const start = addMinutesIso(origin, m.offset_min);
    return {
      member: m,
      uuid: crypto.randomUUID(),
      start,
      end: addMinutesIso(start, m.duration_min),
    };
  });
  await runBatch([
    ...created.flatMap((c) =>
      activityWriteStatements(
        {
          uuid: c.uuid,
          topic: c.member.topic,
          colour: c.member.colour,
          start_at: c.start,
          end_at: c.end,
          note: c.member.note,
          category_ids: c.member.category_ids,
          updated_at: now,
          deleted_at: null,
        },
        false,
      ),
    ),
    ...planWriteStatements(
      {
        uuid: crypto.randomUUID(),
        name: group.name.trim() || "untitled",
        origin_at: origin,
        updated_at: now,
        deleted_at: null,
        members: created.map((c) => c.uuid),
      },
      false,
    ),
  ]);

  const groupLanes = loadLanePrefs(GROUP_LANE_KEY);
  const homeLanes = loadLanePrefs(HOME_LANE_KEY);
  const placed = created.map((c) => {
    const lane = groupLanes.get(c.member.uuid) ?? null;
    if (lane != null) homeLanes.set(c.uuid, lane);
    return {
      uuid: c.uuid,
      offset: c.member.offset_min,
      sort: c.member.sort_order ?? c.member.id,
      lane,
    };
  });
  saveLanePrefs(HOME_LANE_KEY, homeLanes);

  const earliest = Math.min(...placed.map((c) => c.offset));
  const atStart = placed
    .filter((c) => c.offset === earliest)
    .sort(
      (a, b) =>
        (a.lane ?? Number.MAX_SAFE_INTEGER) -
          (b.lane ?? Number.MAX_SAFE_INTEGER) || a.sort - b.sort,
    );
  return atStart[0].uuid;
}
