// What one undo step holds and how it is played back (V3.4 T63). A step is data: the rows and plans
// it changed, each as before and after. Undo writes "before" back, redo "after", but only where the
// store still holds the other side; a row changed some other way since is skipped (T63 Q2).
import type { ActivityObject, GroupTemplateMember } from "../models/types";
import type { LivePlan } from "../db/planInstances";

export type RowTable = "activity" | "member";

export type RowChange =
  | { table: "activity"; id: number; before: ActivityObject | null; after: ActivityObject | null }
  | { table: "member"; id: number; before: GroupTemplateMember | null; after: GroupTemplateMember | null };

/** null on one side: the row (or plan) was not live there, so the step created or deleted it. */
export interface PlanChange {
  id: number;
  before: LivePlan | null;
  after: LivePlan | null;
}

/** What the rows alone can't say (T63 Q24); set by the caller around its writes. */
export type StepHint =
  | { verb: "join"; partner: ActivityObject | GroupTemplateMember }
  | { verb: "template"; name: string }
  | { verb: "blank" }
  | { verb: "pomodoro" }
  | { verb: "import"; name: string };

export interface Step {
  rows: RowChange[];
  plans: PlanChange[];
  hint: StepHint | null;
}

/** The fields a step compares and writes; stamps, ids and sort order are the DB's. */
const ACTIVITY_FIELDS = ["topic", "colour", "start_at", "end_at", "note", "start_col", "end_col", "turn_min", "category_ids"] as const;
const MEMBER_FIELDS = ["topic", "colour", "note", "offset_min", "duration_min", "start_col", "end_col", "turn_min", "category_ids"] as const;

type AnyRow = ActivityObject | GroupTemplateMember;

function fieldsOf(table: RowTable): readonly string[] {
  return table === "activity" ? ACTIVITY_FIELDS : MEMBER_FIELDS;
}

function same(a: unknown, b: unknown): boolean {
  return Array.isArray(a) || Array.isArray(b) ? JSON.stringify(a) === JSON.stringify(b) : a === b;
}

/** The fields whose values differ between two rows of `table`. */
export function changedFields(table: RowTable, a: AnyRow, b: AnyRow): string[] {
  const ra = a as unknown as Record<string, unknown>;
  const rb = b as unknown as Record<string, unknown>;
  return fieldsOf(table).filter((f) => !same(ra[f], rb[f]));
}

/** True when the row change does nothing (a save of the same value). */
function rowIsNoop(c: RowChange): boolean {
  if (c.before == null || c.after == null) return c.before === c.after;
  return changedFields(c.table, c.before, c.after).length === 0;
}

function planSame(a: LivePlan | null, b: LivePlan | null): boolean {
  if (a == null || b == null) return a === b;
  return a.origin_at === b.origin_at && a.name === b.name && same(a.member_ids, b.member_ids);
}

/** The step without changes that do nothing; null when nothing is left. */
export function trimStep(step: Step): Step | null {
  const rows = step.rows.filter((c) => !rowIsNoop(c));
  const plans = step.plans.filter((p) => !planSame(p.before, p.after));
  return rows.length + plans.length === 0 ? null : { ...step, rows, plans };
}

/** Two steps as one (a burst, or writes grouped into one step): the first before, the last after. */
export function mergeSteps(older: Step, newer: Step): Step {
  const rows = [...older.rows];
  for (const c of newer.rows) {
    const at = rows.findIndex((r) => r.table === c.table && r.id === c.id);
    if (at < 0) rows.push(c);
    else rows[at] = { ...rows[at], after: c.after } as RowChange;
  }
  const plans = [...older.plans];
  for (const p of newer.plans) {
    const at = plans.findIndex((q) => q.id === p.id);
    if (at < 0) plans.push(p);
    else plans[at] = { ...plans[at], after: p.after };
  }
  return { rows, plans, hint: newer.hint ?? older.hint };
}

/** The live rows and plans one canvas's stores hold; a missing id is not live. */
export interface WorkingSet {
  activity: Map<number, ActivityObject>;
  member: Map<number, GroupTemplateMember>;
  plan: Map<number, LivePlan>;
}

export type HistoryOp =
  | { kind: "patch"; table: RowTable; id: number; fields: Record<string, unknown>; groupId: number | null }
  | { kind: "tombstone"; table: RowTable; id: number; groupId: number | null }
  | { kind: "restore"; table: RowTable; id: number; fields: Record<string, unknown>; groupId: number | null }
  | { kind: "planOrigin"; id: number; originAt: string }
  | { kind: "planDissolve"; id: number }
  | { kind: "planRestore"; plan: LivePlan };

export interface ApplyPlan {
  ops: HistoryOp[];
  /** Rows skipped as changed since, per step, in the order given. */
  skipped: number[];
  /** The working set after the steps (the caller mirrors it into the stores). */
  work: WorkingSet;
}

function rowsOf(work: WorkingSet, table: RowTable): Map<number, AnyRow> {
  return (table === "activity" ? work.activity : work.member) as Map<number, AnyRow>;
}

function pick(row: AnyRow, fields: readonly string[]): Record<string, unknown> {
  const r = row as unknown as Record<string, unknown>;
  return Object.fromEntries(fields.map((f) => [f, r[f]]));
}

function groupOf(row: AnyRow | null | undefined): number | null {
  return row && "group_id" in row ? row.group_id : null;
}

/** True when the store's row is what the step left (`from`): the same live-ness and field values. */
function rowMatches(table: RowTable, current: AnyRow | undefined, from: AnyRow | null): boolean {
  if (from == null || current == null) return from == null && current == null;
  return changedFields(table, current, from).length === 0;
}

/** One row moved from `from` to `to`, or skipped; returns false when skipped. */
function playRow(work: WorkingSet, c: RowChange, from: AnyRow | null, to: AnyRow | null, ops: HistoryOp[]): boolean {
  const rows = rowsOf(work, c.table);
  const current = rows.get(c.id);
  if (!rowMatches(c.table, current, from)) return false;
  const groupId = groupOf(current ?? to);
  if (to == null) {
    ops.push({ kind: "tombstone", table: c.table, id: c.id, groupId });
    rows.delete(c.id);
  } else if (current == null) {
    ops.push({ kind: "restore", table: c.table, id: c.id, fields: pick(to, fieldsOf(c.table)), groupId });
    rows.set(c.id, to);
  } else {
    const fields = changedFields(c.table, current, to);
    ops.push({ kind: "patch", table: c.table, id: c.id, fields: pick(to, fields), groupId });
    rows.set(c.id, { ...current, ...pick(to, fields) } as AnyRow);
  }
  return true;
}

function playPlan(work: WorkingSet, p: PlanChange, from: LivePlan | null, to: LivePlan | null, ops: HistoryOp[]): boolean {
  const current = work.plan.get(p.id) ?? null;
  if (!planSame(current, from)) return false;
  if (to == null) {
    ops.push({ kind: "planDissolve", id: p.id });
    work.plan.delete(p.id);
  } else if (current == null) {
    ops.push({ kind: "planRestore", plan: to });
    work.plan.set(p.id, to);
  } else {
    ops.push({ kind: "planOrigin", id: p.id, originAt: to.origin_at });
    work.plan.set(p.id, { ...current, origin_at: to.origin_at });
  }
  return true;
}

/**
 * Plays steps one after another on a copy of the working set (an undo walks each step backwards),
 * checking every row against what the step left; returns the writes, the skips and the result.
 */
export function planApply(start: WorkingSet, steps: Step[], direction: "undo" | "redo"): ApplyPlan {
  const work: WorkingSet = { activity: new Map(start.activity), member: new Map(start.member), plan: new Map(start.plan) };
  const ops: HistoryOp[] = [];
  const skipped = steps.map((step) => {
    let miss = 0;
    const rows = direction === "undo" ? [...step.rows].reverse() : step.rows;
    const plans = direction === "undo" ? [...step.plans].reverse() : step.plans;
    for (const c of rows) {
      const [from, to] = direction === "undo" ? [c.after, c.before] : [c.before, c.after];
      if (!playRow(work, c, from, to, ops)) miss++;
    }
    for (const p of plans) {
      const [from, to] = direction === "undo" ? [p.after, p.before] : [p.before, p.after];
      playPlan(work, p, from, to, ops);
    }
    return miss;
  });
  return { ops, skipped, work };
}

/** The ids a step touches, per table (the canvas pans to them, the editor re-reads them). */
export function touchedIds(step: Step, table: RowTable): number[] {
  return step.rows.filter((c) => c.table === table).map((c) => c.id);
}
