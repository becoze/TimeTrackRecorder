// The main lane before a sub-lane (V3.4 T75 Q6 – Q11): after a position session ends, an editor time
// change or a delete, a Line left beside an empty centre moves into it, in the same batch and undo step
// as the change, its stamp moved. The rule is `promotedRows` (lib/timeline/lineColumns.ts); here are
// the pieces both stores share. Imports no store.
import type { Statement } from "../lib/db/batch";
import { heldOps, type RowChange } from "../lib/history/step";
import { historyStatements } from "../lib/history/writes";

/** The fields a change may carry that move a station; any other edit promotes nothing. */
const STATION_FIELDS = ["start_at", "end_at", "offset_min", "duration_min", "start_col", "end_col", "turn_min", "start_slot", "end_slot"] as const;

export function movesStation(patch: object): boolean {
  return STATION_FIELDS.some((k) => (patch as Record<string, unknown>)[k] !== undefined);
}

/** The promotions' writes at the change's stamp, for its batch; none when there are none. */
export function promotionWrites(changes: RowChange[]): ((stamp: string) => Statement[]) | undefined {
  if (changes.length === 0) return undefined;
  return (stamp) => historyStatements(heldOps({ rows: changes, plans: [], hint: null }), stamp);
}

/** The promoted rows as the database now holds them: their new slots, the change's stamp. */
export function promotedAfters<R>(changes: RowChange[], stamp: string): R[] {
  return changes.flatMap((c) => (c.after ? [{ ...c.after, updated_at: stamp } as R] : []));
}
