// Undo, redo and jumps on a canvas's history (V3.4 T63). Each one waits for the writes before it,
// then is a single `runBatch` (Q18): the steps are played on a copy of what the stores hold, a row
// changed some other way since is skipped (Q2, Q19), and the stores lay what was written onto the
// rows they hold then (no re-read; check CHK-2). The canvases listen to pan to the change (Q20); the
// editor re-reads on `revision` (Q9).
import { ref, shallowReactive } from "vue";
import { runBatch } from "../lib/db/batch";
import { whenIdle } from "../lib/db/client";
import type { LivePlan } from "../lib/db/planInstances";
import { canRedo, canUndo, moveCursor, pathTo, redoEntry, undoEntry } from "../lib/history/history";
import { mirrorOf, planApply, touchedIds, type HistoryOp, type RowMirror, type WorkingSet } from "../lib/history/step";
import { nameText } from "../lib/history/stepName";
import { historyStatements } from "../lib/history/writes";
import type { ActivityObject, GroupTemplateMember } from "../lib/models/types";
import { HOME_HISTORY, historyOf, holdSteps, releaseSteps, setHistory, setTagNamer } from "./canvasHistory";
import { errorText } from "./listStore";
import { endSession, sessionPending } from "./positionSession";
import { useActivities } from "./useActivities";
import { useCategories } from "./useCategories";
import { useGroupMembers } from "./useGroupMembers";
import { usePlans } from "./usePlans";

setTagNamer((id) => useCategories().categories.value.find((c) => c.id === id)?.name ?? "tag");

export interface AppliedIds {
  activity: number[];
  member: number[];
}

type AppliedListener = (key: string, ids: AppliedIds) => void;

const applying = ref(false);
/** Rows skipped the last time each entry was played (Q19), by entry id. */
const skipped = shallowReactive(new Map<number, number>());
/** Histories with a skip or an error the panel hasn't shown yet: the toggle's Red dot (Q19). */
const unseen = shallowReactive(new Set<string>());
const panelOpen = shallowReactive(new Set<string>());
/** The last failed undo, redo or jump per history; the panel shows it. */
const errors = shallowReactive(new Map<string, string>());
/** Bumps after every undo, redo or jump: an open editor re-reads its row (Q9). */
const revision = ref(0);
const listeners = new Set<AppliedListener>();

function groupIdOf(key: string): number | null {
  return key.startsWith("group:") ? Number(key.slice(6)) : null;
}

/** What this history's stores hold now; null when its group isn't the one open. */
function workingSet(key: string): WorkingSet | null {
  if (key === HOME_HISTORY) {
    return {
      activity: new Map(useActivities().activities.value.map((a) => [a.id, a])),
      member: new Map(),
      plan: new Map(usePlans().plans.value.map((p) => [p.id, p])),
    };
  }
  const members = useGroupMembers();
  if (members.groupId.value == null || members.groupId.value !== groupIdOf(key)) return null;
  return { activity: new Map(), member: new Map(members.rows.value.map((m) => [m.id, m])), plan: new Map() };
}

/** What was written to one table, laid onto the rows its store holds now, stamped. */
function laid<R extends { id: number }>(mirrors: RowMirror[], held: R[], stamp: string): { upserts: R[]; drops: number[] } {
  const byId = new Map(held.map((r) => [r.id, r]));
  const upserts: R[] = [];
  const drops: number[] = [];
  for (const m of mirrors) {
    if (m.gone) drops.push(m.id);
    const base = (m.restored as R | null) ?? byId.get(m.id);
    if (!m.gone && base) upserts.push({ ...base, ...m.fields, updated_at: stamp, deleted_at: null });
  }
  return { upserts, drops };
}

function mirrorPlans(ops: ReturnType<typeof mirrorOf>["plans"], stamp: string) {
  const byId = new Map(usePlans().plans.value.map((p) => [p.id, p]));
  const upserts: LivePlan[] = [];
  const drops = ops.filter((m) => m.gone).map((m) => m.id);
  for (const m of ops) {
    const base = m.restored ?? byId.get(m.id);
    if (!m.gone && base) upserts.push({ ...base, ...(m.originAt ? { origin_at: m.originAt } : {}), updated_at: stamp, deleted_at: null });
  }
  if (upserts.length + drops.length > 0) usePlans().mirror(upserts, drops);
}

function mirror(key: string, ops: HistoryOp[], stamp: string) {
  const written = mirrorOf(ops);
  if (key === HOME_HISTORY) {
    const acts = useActivities();
    const rows = laid<ActivityObject>(written.rows.filter((m) => m.table === "activity"), acts.activities.value, stamp);
    if (rows.upserts.length > 0) acts.upsertRows(rows.upserts);
    if (rows.drops.length > 0) acts.dropRows(rows.drops);
    mirrorPlans(written.plans, stamp);
    return;
  }
  const owner = groupIdOf(key);
  if (owner == null || written.rows.length === 0) return;
  const members = useGroupMembers();
  const rows = laid<GroupTemplateMember>(written.rows.filter((m) => m.table === "member"), members.rows.value, stamp);
  members.mirror(owner, rows.upserts, rows.drops, stamp);
}

function report(key: string, message: string | null) {
  if (message == null) errors.delete(key);
  else errors.set(key, message);
  if (message != null && !panelOpen.has(key)) unseen.add(key);
}

/**
 * Moves the history's cursor to `target` (0 = Start; or worked out from the cursor once the writes
 * before it have landed), writing every step in between at once. A save still in flight (the
 * editor's, as focus leaves it for the Undo button) lands and records first (check CHK-2).
 */
async function moveTo(key: string, target: number | ((cursor: number) => number)): Promise<void> {
  if (applying.value) return;
  applying.value = true;
  try {
    // A failed move removes its own step. Continuing would target an earlier edit.
    if (sessionPending() && !(await endSession())) return;
    await whenIdle();
    if (sessionPending()) return; // A new drag began while waiting. Leave the new selection's history alone.
    await play(key, typeof target === "number" ? target : target(historyOf(key).cursor));
  } finally {
    releaseSteps(key);
    applying.value = false;
  }
}

async function play(key: string, target: number) {
  const path = pathTo(historyOf(key), target);
  const start = workingSet(key);
  if (path.entries.length === 0 || !start) return;
  const plan = planApply(start, path.entries.map((e) => e.value.step), path.direction);
  const stamp = new Date().toISOString();
  holdSteps(key);
  try {
    if (plan.ops.length > 0) await runBatch(historyStatements(plan.ops, stamp));
  } catch (e) {
    console.error("Undo history write failed", e);
    report(key, errorText(e));
    return;
  }
  report(key, null);
  mirror(key, plan.ops, stamp);
  setHistory(key, moveCursor(historyOf(key), target));
  path.entries.forEach((e, i) => (plan.skipped[i] > 0 ? skipped.set(e.id, plan.skipped[i]) : skipped.delete(e.id)));
  if (plan.skipped.some((n) => n > 0) && !panelOpen.has(key)) unseen.add(key);
  // A late Undo in a previous group must not reset the open member editor.
  if (key === HOME_HISTORY || groupIdOf(key) === useGroupMembers().groupId.value) revision.value++;
  const steps = path.entries.map((e) => e.value.step);
  const ids: AppliedIds = {
    activity: [...new Set(steps.flatMap((s) => touchedIds(s, "activity")))],
    member: [...new Set(steps.flatMap((s) => touchedIds(s, "member")))],
  };
  for (const listen of listeners) listen(key, ids);
}

function undo(key: string): Promise<void> {
  return moveTo(key, (cursor) => cursor - 1);
}

function redo(key: string): Promise<void> {
  return moveTo(key, (cursor) => cursor + 1);
}

/** What the buttons show: whether each works and the step it would act on (Q11). */
function summary(key: string) {
  const h = historyOf(key);
  const u = undoEntry(h);
  const r = redoEntry(h);
  return {
    canUndo: canUndo(h),
    canRedo: canRedo(h),
    undoName: u ? nameText(u.value.name) : null,
    redoName: r ? nameText(r.value.name) : null,
  };
}

function setPanelOpen(key: string, open: boolean) {
  if (open) {
    panelOpen.add(key);
    unseen.delete(key);
  } else {
    panelOpen.delete(key);
  }
}

/** Called after each undo, redo or jump; returns the unsubscribe. */
function onApplied(listen: AppliedListener): () => void {
  listeners.add(listen);
  return () => listeners.delete(listen);
}

export function useCanvasHistory() {
  return {
    applying,
    skipped,
    unseen,
    panelOpen,
    errors,
    revision,
    historyOf,
    summary,
    moveTo,
    undo,
    redo,
    setPanelOpen,
    onApplied,
  };
}
