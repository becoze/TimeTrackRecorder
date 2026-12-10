/**
 * Places every live row that has no station columns yet (V3.4 T62): on the first open after the
 * upgrade, in the order this device showed (its old lane keys, then deleted), and after an old
 * import. Then the main lane before a sub-lane (T75 Q12): a Line beside an empty centre moves in,
 * on Home and in each group. One batch for both tables, not stamped; nothing happens, beyond two
 * counts, when every row is placed and in the centre.
 */
import type { Statement } from "../lib/db/batch";
import { hasUnsettledActivities, listActivities, placeActivityStatement, slotActivityStatement } from "../lib/db/activities";
import { hasUnsettledMembers, listAllLiveMembers, placeMemberStatement, slotMemberStatement } from "../lib/db/groups";
import { runBatch } from "../lib/db/batch";
import type { GroupTemplateMember } from "../lib/models/types";
import { epochSpan, placeActivities, placeMembers, promotedRows } from "../lib/timeline/lineColumns";
import { GROUP_LANES_KEY, HOME_LANES_KEY, clearLanePrefs, loadLanePrefs } from "../lib/timeline/canvasKit/lanePrefs";

type Slotted = { id: number; start_col: number | null; end_col: number | null; start_slot: number; end_slot: number; turn_min: number | null };

/** The rows with their new columns laid on: straight there, as the place statements write them. */
function withColumns<R extends Slotted>(rows: R[], placed: Map<number, number>): R[] {
  return rows.map((r) => (placed.has(r.id) ? { ...r, start_col: placed.get(r.id)!, end_col: placed.get(r.id)! } : r));
}

/** One canvas's rows beside an empty centre, moved in, as statements. */
function tidy<R extends Slotted>(rows: R[], spanOf: (r: R) => { start: number; end: number }, slot: typeof slotActivityStatement): Statement[] {
  return promotedRows(rows, rows, spanOf).map(({ after }) => slot(after.id, after.start_slot, after.end_slot, after.turn_min));
}

function byGroup(members: GroupTemplateMember[]): GroupTemplateMember[][] {
  const groups = new Map<number, GroupTemplateMember[]>();
  for (const m of members) groups.set(m.group_id, [...(groups.get(m.group_id) ?? []), m]);
  return [...groups.values()];
}

/** Returns how many writes it made (rows placed and rows moved into the centre). */
export async function placeUnplacedLines(): Promise<number> {
  const [activitiesLeft, membersLeft] = await Promise.all([hasUnsettledActivities(), hasUnsettledMembers()]);
  if (!activitiesLeft && !membersLeft) {
    clearLanePrefs();
    return 0;
  }
  const [rows, members] = await Promise.all([
    activitiesLeft ? listActivities() : Promise.resolve([]),
    membersLeft ? listAllLiveMembers() : Promise.resolve([]),
  ]);
  const home = loadLanePrefs(HOME_LANES_KEY);
  const group = loadLanePrefs(GROUP_LANES_KEY);
  const placedRows = placeActivities(rows, (uuid) => home.get(uuid));
  const placedMembers = placeMembers(members, (uuid) => group.get(uuid));
  const now = new Date();
  const statements = [
    ...[...placedRows].map(([id, col]) => placeActivityStatement(id, col)),
    ...[...placedMembers].map(([id, col]) => placeMemberStatement(id, col)),
    ...tidy(withColumns(rows, placedRows), (r) => epochSpan(r.start_at, r.end_at, now), slotActivityStatement),
    ...byGroup(withColumns(members, placedMembers)).flatMap((list) =>
      tidy(list, (m) => ({ start: m.offset_min, end: m.offset_min + m.duration_min }), slotMemberStatement),
    ),
  ];
  if (statements.length > 0) await runBatch(statements);
  clearLanePrefs();
  return statements.length;
}
