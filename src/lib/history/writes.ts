// An undo, redo or jump as statements for one `runBatch` (V3.4 T63 Q18): every row and plan it
// touches is stamped `stamp`; a member's group is stamped once.
import type { Statement } from "../db/batch";
import { activityPatchStatements, restoreActivityStatement, tombstoneActivity } from "../db/activities";
import {
  memberPatchStatements,
  restoreMemberStatement,
  tombstoneMemberStatement,
  touchGroupStatement,
} from "../db/groups";
import { dissolvePlanStatements, planOriginStatement, restorePlanStatements } from "../db/planInstances";
import type { HistoryOp } from "./step";

function patchOf(op: { table: "activity" | "member"; id: number; fields: Record<string, unknown> }, stamp: string): Statement[] {
  return op.table === "activity"
    ? activityPatchStatements(op.id, op.fields, stamp)
    : memberPatchStatements(op.id, op.fields, stamp);
}

function opStatements(op: HistoryOp, stamp: string): Statement[] {
  switch (op.kind) {
    case "patch":
      return patchOf(op, stamp);
    case "tombstone":
      return [op.table === "activity" ? tombstoneActivity(op.id, stamp) : tombstoneMemberStatement(op.id, stamp)];
    case "restore":
      return [
        op.table === "activity" ? restoreActivityStatement(op.id, stamp) : restoreMemberStatement(op.id, stamp),
        ...patchOf(op, stamp),
      ];
    case "planOrigin":
      return [planOriginStatement(op.id, op.originAt, stamp)];
    case "planDissolve":
      return dissolvePlanStatements(op.id, stamp);
    case "planRestore":
      return restorePlanStatements(op.plan, stamp);
  }
}

export function historyStatements(ops: HistoryOp[], stamp: string): Statement[] {
  const groups = new Set<number>();
  for (const op of ops) if ("groupId" in op && op.groupId != null) groups.add(op.groupId);
  return [...ops.flatMap((op) => opStatements(op, stamp)), ...[...groups].map((g) => touchGroupStatement(g, stamp))];
}
