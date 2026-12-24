// What one undo step holds and how it is played back (V3.4 T63). A step is data: the rows and plans
// it changed, each as before and after. Undo writes "before" back, redo "after", but only where the
// store still holds the other side; a row changed some other way since is skipped (T63 Q2).
import type { ActivityObject, GroupTemplateMember } from "../models/types";
import type { LivePlan } from "../db/planInstances";
import type { StyleId } from "../timeline/canvasStyles";

type RowsByTable = { activity: ActivityObject; member: GroupTemplateMember };
export type RowTable = keyof RowsByTable;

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
  | { verb: "import"; name: string }
  /** A junction moved as a whole (V3.4 T65 Q42, Q63): named by the selected row and its station there. */
  | { verb: "junction"; ownerId: number; station: "start" | "end" | "dot" }
  /** A Sort or Curve style run on screen (V3.4 T66, T67 Q22): which style and how many activities moved. */
  | { verb: "style"; id: StyleId; count: number }
  /** A Straighten from the station menus (V3.4 T66 Q18). */
  | { verb: "straighten" }
  /** An Auto turn from the station menus (V3.4 T67 Q6, Q22). */
  | { verb: "autoTurn" };

export interface Step {
  rows: RowChange[];
  plans: PlanChange[];
  hint: StepHint | null;
}

/** The fields a step compares and writes; stamps, ids and sort order are the DB's. */
const ACTIVITY_FIELDS = ["topic", "colour", "start_at", "end_at", "note", "start_col", "end_col", "turn_min", "start_slot", "end_slot", "category_ids"] as const;
const MEMBER_FIELDS = ["topic", "colour", "note", "offset_min", "duration_min", "start_col", "end_col", "turn_min", "start_slot", "end_slot", "category_ids"] as const;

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

/** Apply a canvas move in order. Each row has one original and one final position for Undo. */
export function moveRows<T extends RowTable>(
  table: T,
  rows: RowsByTable[T][],
  moves: { id: number; patch: Partial<RowsByTable[T]> }[],
  finish?: (row: RowsByTable[T]) => RowsByTable[T],
) {
  type Row = RowsByTable[T];
  const next = new Map<number, Row>();
  for (const row of rows) next.set(row.id, row);
  const changes = new Map<number, { table: T; id: number; before: Row; after: Row }>();
  for (const { id, patch } of moves) {
    const current = next.get(id);
    if (!current) continue;
    const moved = { ...current, ...patch };
    const after = finish ? finish(moved) : moved;
    next.set(id, after);
    changes.set(id, { table, id, before: changes.get(id)?.before ?? current, after });
  }
  return { next: [...next.values()], changes: [...changes.values()] };
}

/** Keep first-seen order, the first before and the last after. Row ids are local to their table. */
function mergeChanges<T extends RowChange | PlanChange>(older: T[], newer: T[]): T[] {
  const changes = new Map<string | number, T>();
  for (const change of [...older, ...newer]) {
    const key = "table" in change ? `${change.table}:${change.id}` : change.id;
    const first = changes.get(key);
    changes.set(key, first ? { ...first, after: change.after } : change);
  }
  return [...changes.values()];
}

export function mergeSteps(older: Step, newer: Step): Step {
  return {
    rows: mergeChanges(older.rows, newer.rows),
    plans: mergeChanges(older.plans, newer.plans),
    hint: newer.hint ?? older.hint,
  };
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
  | { kind: "restore"; table: RowTable; id: number; fields: Record<string, unknown>; row: AnyRow; groupId: number | null }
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

/**
 * The fields a change is about: those it changed (first before vs last after), or the whole row
 * for a create or delete (T63 check CHK-1).
 */
function touchedFields(c: RowChange): readonly string[] {
  return c.before && c.after ? changedFields(c.table, c.before, c.after) : fieldsOf(c.table);
}

/**
 * True when the store's row is what the step left (`from`) on the fields the step touched: the
 * same live-ness, and those values. Fields it didn't touch may have moved since (a Doing started,
 * a tag stripped) and don't block it (Q2).
 */
function rowMatches(current: AnyRow | undefined, from: AnyRow | null, fields: readonly string[]): boolean {
  if (from == null || current == null) return from == null && current == null;
  const cur = current as unknown as Record<string, unknown>;
  const was = from as unknown as Record<string, unknown>;
  return fields.every((f) => same(cur[f], was[f]));
}

/** One row moved from `from` to `to`, or skipped; returns false when skipped. */
function playRow(work: WorkingSet, c: RowChange, from: AnyRow | null, to: AnyRow | null, ops: HistoryOp[]): boolean {
  const rows = rowsOf(work, c.table);
  const current = rows.get(c.id);
  const touched = touchedFields(c);
  if (!rowMatches(current, from, touched)) return false;
  const groupId = groupOf(current ?? to);
  if (to == null) {
    ops.push({ kind: "tombstone", table: c.table, id: c.id, groupId });
    rows.delete(c.id);
  } else if (current == null) {
    ops.push({ kind: "restore", table: c.table, id: c.id, fields: pick(to, fieldsOf(c.table)), row: to, groupId });
    rows.set(c.id, to);
  } else {
    // Only what the step changed is written back; the rest of the row stays as it is now.
    ops.push({ kind: "patch", table: c.table, id: c.id, fields: pick(to, touched), groupId });
    rows.set(c.id, { ...current, ...pick(to, touched) } as AnyRow);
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

/** What an apply wrote to one row, for the stores to mirror onto the row they hold then. */
export interface RowMirror {
  table: RowTable;
  id: number;
  /** Tombstoned by the apply: the stores drop it. */
  gone: boolean;
  /** Brought back by the apply: its whole row (before `fields`). */
  restored: AnyRow | null;
  /** Field values written on top. */
  fields: Record<string, unknown>;
}

export interface PlanMirror {
  id: number;
  gone: boolean;
  restored: LivePlan | null;
  originAt: string | null;
}

/**
 * The writes of an apply folded per row and plan, in order (T63 check CHK-2): the stores lay only
 * these onto the rows they hold when it lands, never a copy read before it.
 */
export function mirrorOf(ops: HistoryOp[]): { rows: RowMirror[]; plans: PlanMirror[] } {
  const rows = new Map<string, RowMirror>();
  const plans = new Map<number, PlanMirror>();
  const rowOf = (table: RowTable, id: number) => {
    const key = `${table}:${id}`;
    const m = rows.get(key) ?? { table, id, gone: false, restored: null, fields: {} };
    rows.set(key, m);
    return m;
  };
  const planOf = (id: number) => {
    const m = plans.get(id) ?? { id, gone: false, restored: null, originAt: null };
    plans.set(id, m);
    return m;
  };
  for (const op of ops) {
    switch (op.kind) {
      case "tombstone":
        Object.assign(rowOf(op.table, op.id), { gone: true, restored: null, fields: {} });
        break;
      case "restore":
        Object.assign(rowOf(op.table, op.id), { gone: false, restored: op.row, fields: {} });
        break;
      case "patch": {
        const m = rowOf(op.table, op.id);
        m.fields = { ...m.fields, ...op.fields };
        break;
      }
      case "planDissolve":
        Object.assign(planOf(op.id), { gone: true, restored: null, originAt: null });
        break;
      case "planRestore":
        Object.assign(planOf(op.plan.id), { gone: false, restored: op.plan, originAt: null });
        break;
      case "planOrigin":
        planOf(op.id).originAt = op.originAt;
        break;
    }
  }
  return { rows: [...rows.values()], plans: [...plans.values()] };
}

/**
 * A held step's writes (V3.4 T68): what it changed, written forward. The stores already hold the
 * "after" side, so nothing is checked; a create or a delete is never held.
 */
export function heldOps(step: Step): HistoryOp[] {
  const ops: HistoryOp[] = [];
  for (const c of step.rows) {
    if (c.before == null || c.after == null) continue;
    const fields = changedFields(c.table, c.before, c.after);
    if (fields.length > 0) ops.push({ kind: "patch", table: c.table, id: c.id, fields: pick(c.after, fields), groupId: groupOf(c.after) });
  }
  for (const p of step.plans) {
    if (p.before && p.after && p.before.origin_at !== p.after.origin_at) ops.push({ kind: "planOrigin", id: p.id, originAt: p.after.origin_at });
  }
  return ops;
}

/**
 * A failed held save, put back (T68 Q8): the "before" value of each field the step changed that
 * still shows its "after" value; a field changed again since keeps its newer value.
 */
export function revertFields(c: RowChange, current: AnyRow | undefined): Record<string, unknown> {
  if (!current || !c.before || !c.after) return {};
  const cur = current as unknown as Record<string, unknown>;
  const after = c.after as unknown as Record<string, unknown>;
  const fields = changedFields(c.table, c.before, c.after).filter((f) => same(cur[f], after[f]));
  return pick(c.before, fields);
}

/** The ids a step touches, per table (the canvas pans to them, the editor re-reads them). */
export function touchedIds(step: Step, table: RowTable): number[] {
  return step.rows.filter((c) => c.table === table).map((c) => c.id);
}
