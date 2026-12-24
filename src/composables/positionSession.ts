// Canvas position sessions (V3.4 T68). Moves of one selected activity (or sandbox member) are held
// in the stores, so every view shows them, and saved once, as one `runBatch` and one undo step, when
// the user stops moving it: another selection, the editor, another page, another feature, an undo,
// the window losing focus or closing (T68 rule 4–8). Until then the database lags the stores
// (contract CP-28). The open session shows in its history as a live entry that grows (Q10).
// This module imports no store, so the stores can import it; each store hands in its mirror.
import { runBatch } from "../lib/db/batch";
import { GROUP_MAX_ABS_MIN } from "../lib/timeline/group";
import { isDoingEnd } from "../lib/timeline/doing";
import type { LivePlan } from "../lib/db/planInstances";
import { changedFields, heldOps, mergeSteps, revertFields, trimStep, type PlanChange, type RowChange, type RowTable, type Step } from "../lib/history/step";
import { historyStatements } from "../lib/history/writes";
import type { ActivityObject, GroupTemplateMember } from "../lib/models/types";
import { closeHistoryBurst, forgetBurst, recordStep, reviseBurst } from "./canvasHistory";
import { errorText } from "./listStore";
import { useToasts } from "./useToasts";

type AnyRow = ActivityObject | GroupTemplateMember;

/** How a store shows a row it holds, and lays fields onto it (a stamp, or a revert). */
interface Mirror<R> {
  get(id: number): R | undefined;
  lay(id: number, fields: Record<string, unknown>, saved?: R): void;
  /** Its rows the changes left beside an empty centre, moved in (V3.4 T75); the store holds the changes. */
  promote?(changes: RowChange[]): RowChange[];
}

interface OpenSession {
  key: string;
  /** The selected row that owns the session (`activity:12`, `member:4`). */
  owner: string;
  mergeKey: string;
  step: Step;
}

const rowMirrors = new Map<RowTable, Mirror<AnyRow>>();
let planMirror: Mirror<LivePlan> | null = null;
let open: OpenSession | null = null;
const saving = new Map<OpenSession, Promise<boolean>>();
let sessions = 0;
/** A save on close failed once: the next close quits without it (Q6). */
let closeRefused = false;

const SAVE_TOAST = "position-save";

export function registerRowMirror(table: RowTable, mirror: Mirror<AnyRow>) {
  rowMirrors.set(table, mirror);
}

export function registerPlanMirror(mirror: Mirror<LivePlan>) {
  planMirror = mirror;
}

/**
 * A move the store now holds, as a step (before and after). The first one opens a session; a move
 * of another row, or on another canvas, ends the open one first (it saves on its own).
 */
export function holdStep(key: string, owner: string, step: Step) {
  if (open && (open.key !== key || open.owner !== owner)) void endSession();
  if (open) {
    open.step = mergeSteps(open.step, step);
  } else {
    open = { key, owner, mergeKey: `session:${++sessions}`, step };
  }
  recordStep(key, step, open.mergeKey);
}

/** True while held moves are not in the database yet: a session open, or a save in flight. */
export function sessionPending(): boolean {
  return open != null || saving.size > 0;
}

/**
 * Ends the open session (it saves) and waits for every save still in flight; true when all saved.
 * Never throws: a failed save is put back and shown (Q8).
 */
export function endSession(): Promise<boolean> {
  if (open) {
    const s = open;
    open = null;
    addPromotions(s);
    closeHistoryBurst(s.key);
    // A failed write must correct the following moves before their statements are built.
    const previous = [...saving.values()].pop();
    const save = previous ? previous.then(() => saveSession(s)) : saveSession(s);
    saving.set(s, save);
    void save.finally(() => saving.delete(s));
  }
  return Promise.all(saving.values()).then((done) => done.every(Boolean));
}

/**
 * The main lane before a sub-lane (V3.4 T75 Q9, Q10): rows the session's moves left beside an empty
 * centre move in, shown at once and saved and undone with the session.
 */
function addPromotions(s: OpenSession) {
  const net = trimStep(s.step);
  if (!net) return;
  const rows = [...rowMirrors].flatMap(([table, m]) => m.promote?.(net.rows.filter((c) => c.table === table)) ?? []);
  if (rows.length === 0) return;
  for (const c of rows) {
    if (c.after) rowMirrors.get(c.table)?.lay(c.id, { start_slot: c.after.start_slot, end_slot: c.after.end_slot, turn_min: c.after.turn_min });
  }
  const step: Step = { rows, plans: [], hint: null };
  s.step = mergeSteps(s.step, step);
  recordStep(s.key, step, s.mergeKey);
}

async function saveSession(s: OpenSession): Promise<boolean> {
  const step = trimStep(s.step);
  if (!step) {
    forgetBurst(s.key, s.mergeKey); // moved and back: nothing to save or undo (Q9)
    return true;
  }
  const stamp = new Date().toISOString();
  try {
    await runBatch(historyStatements(heldOps(step), stamp));
  } catch (e) {
    console.error("Position save failed", e);
    const later = [...saving.keys()].filter((next) => next !== s && next.key === s.key);
    if (open?.key === s.key) later.push(open);
    putBack(step, later);
    forgetBurst(s.key, s.mergeKey);
    useToasts().show({ id: SAVE_TOAST, kind: "error", title: "Moves not saved", description: errorText(e) });
    return false;
  }
  // The stores already hold the values: only the stamp is new, so a newer hold on the row is kept.
  for (const c of step.rows) rowMirrors.get(c.table)?.lay(c.id, { updated_at: stamp }, c.after ?? undefined);
  for (const p of step.plans) planMirror?.lay(p.id, { updated_at: stamp });
  return true;
}

/** A correction must not split a valid resize into an invalid start and end. */
function invalidTimePair(row: AnyRow): string[] {
  if ("offset_min" in row) {
    return row.offset_min + row.duration_min > GROUP_MAX_ABS_MIN ? ["offset_min", "duration_min"] : [];
  }
  if (!isDoingEnd(row.end_at) && Date.parse(row.start_at) > Date.parse(row.end_at)) return ["start_at", "end_at"];
  return [];
}

/** Carry each correction forward until a newer move changes that field. */
function putBackRow(c: RowChange, later: OpenSession[]) {
  const mirror = rowMirrors.get(c.table);
  const live = revertFields(c, mirror?.get(c.id));
  const restore = revertFields(c, c.after ?? undefined);
  for (const session of later) {
    const next = session.step.rows.find((r) => r.table === c.table && r.id === c.id);
    if (!next?.before || !next.after) continue;
    const edited = changedFields(next.table, next.before, next.after);
    next.before = { ...next.before, ...restore };
    for (const field of edited) delete restore[field];
    for (const field of invalidTimePair({ ...next.after, ...restore })) delete restore[field];
    next.after = { ...next.after, ...restore };
  }
  for (const field of Object.keys(live)) if (!(field in restore)) delete live[field];
  if (Object.keys(live).length) mirror?.lay(c.id, live);
}

/** A later shift keeps its chosen origin. Its Undo must lead back to the saved origin. */
function putBackPlan(p: PlanChange, later: OpenSession[]) {
  if (!p.before || !p.after) return;
  const origin_at = p.before.origin_at;
  for (const session of later) {
    const next = session.step.plans.find((plan) => plan.id === p.id);
    if (!next?.before || !next.after) continue;
    const shifted = next.before.origin_at !== next.after.origin_at;
    next.before = { ...next.before, origin_at };
    if (shifted) return;
    next.after = { ...next.after, origin_at };
  }
  if (planMirror?.get(p.id)?.origin_at === p.after.origin_at) planMirror.lay(p.id, { origin_at });
}

function putBack(step: Step, later: OpenSession[]) {
  for (const c of step.rows) putBackRow(c, later);
  for (const p of step.plans) putBackPlan(p, later);
  for (const session of later) reviseBurst(session.key, session.mergeKey, session.step);
}

/**
 * The window asks to close (Q6): the session saves first. When the save fails, the window stays
 * open once; the next close quits without it.
 */
export async function mayClose(): Promise<boolean> {
  if (await endSession()) {
    closeRefused = false;
    return true;
  }
  if (closeRefused) return true;
  closeRefused = true;
  useToasts().show({ id: SAVE_TOAST, kind: "error", title: "Moves not saved", description: "Close again to quit without them." });
  return false;
}
