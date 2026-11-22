/**
 * Places every live row that has no station columns yet (V3.4 T62): on the first open after the
 * upgrade, in the order this device showed (its old lane keys), and after an old import. One batch
 * for both tables; nothing happens, beyond two counts, when every row is placed. The old keys stay
 * until T62's close (developer, 2026-11-22), so the first upgrade on real data can be re-checked.
 */
import { hasUnplacedActivities, listActivities, placeActivityStatement } from "../lib/db/activities";
import { hasUnplacedMembers, listAllLiveMembers, placeMemberStatement } from "../lib/db/groups";
import { runBatch } from "../lib/db/batch";
import { placeActivities, placeMembers } from "../lib/timeline/lineColumns";
import { GROUP_LANES_KEY, HOME_LANES_KEY, loadLanePrefs } from "../lib/timeline/canvasKit/lanePrefs";

/** Returns how many rows it placed. */
export async function placeUnplacedLines(): Promise<number> {
  const [activitiesLeft, membersLeft] = await Promise.all([hasUnplacedActivities(), hasUnplacedMembers()]);
  if (!activitiesLeft && !membersLeft) return 0;
  const [rows, members] = await Promise.all([
    activitiesLeft ? listActivities() : Promise.resolve([]),
    membersLeft ? listAllLiveMembers() : Promise.resolve([]),
  ]);
  const home = loadLanePrefs(HOME_LANES_KEY);
  const group = loadLanePrefs(GROUP_LANES_KEY);
  const statements = [
    ...[...placeActivities(rows, (uuid) => home.get(uuid))].map(([id, col]) => placeActivityStatement(id, col)),
    ...[...placeMembers(members, (uuid) => group.get(uuid))].map(([id, col]) => placeMemberStatement(id, col)),
  ];
  if (statements.length > 0) await runBatch(statements);
  return statements.length;
}
