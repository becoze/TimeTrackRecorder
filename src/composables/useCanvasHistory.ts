// Undo, redo and jumps on a canvas's history (V3.4 T63). Each one is a single `runBatch` (Q18): the
// steps are played on a copy of what the stores hold, a row changed some other way since is skipped
// (Q2, Q19), then the stores mirror the result (no re-read). The canvases listen to pan to the change
// (Q20); the editor re-reads on `revision` (Q9).
import { ref, shallowReactive } from "vue";
import { runBatch } from "../lib/db/batch";
import type { LivePlan } from "../lib/db/planInstances";
import { canRedo, canUndo, moveCursor, pathTo, redoEntry, undoEntry } from "../lib/history/history";
import { planApply, touchedIds, type WorkingSet } from "../lib/history/step";
import { nameText } from "../lib/history/stepName";
import { historyStatements } from "../lib/history/writes";
import type { ActivityObject, GroupTemplateMember } from "../lib/models/types";
import { HOME_HISTORY, historyOf, setHistory, setTagNamer } from "./canvasHistory";
import { errorText } from "./listStore";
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

/** Rows that differ between two working maps: changed or restored ones stamped, the rest dropped. */
function diff<R extends { id: number; updated_at: string; deleted_at: string | null }>(
  start: Map<number, R>,
  end: Map<number, R>,
  stamp: string,
): { upserts: R[]; drops: number[] } {
  const upserts = [...end.values()].filter((r) => start.get(r.id) !== r).map((r) => ({ ...r, updated_at: stamp, deleted_at: null }));
  const drops = [...start.keys()].filter((id) => !end.has(id));
  return { upserts, drops };
}

function mirror(key: string, start: WorkingSet, end: WorkingSet, stamp: string) {
  if (key === HOME_HISTORY) {
    const rows = diff<ActivityObject>(start.activity, end.activity, stamp);
    if (rows.upserts.length > 0) useActivities().upsertRows(rows.upserts);
    if (rows.drops.length > 0) useActivities().dropRows(rows.drops);
    const plans = diff<LivePlan>(start.plan, end.plan, stamp);
    if (plans.upserts.length + plans.drops.length > 0) usePlans().mirror(plans.upserts, plans.drops);
    return;
  }
  const members = diff<GroupTemplateMember>(start.member, end.member, stamp);
  if (members.upserts.length + members.drops.length > 0) useGroupMembers().mirror(members.upserts, members.drops, stamp);
}

function report(key: string, message: string | null) {
  if (message == null) errors.delete(key);
  else errors.set(key, message);
  if (message != null && !panelOpen.has(key)) unseen.add(key);
}

/** Moves the history's cursor to `target` (0 = Start), writing every step in between at once. */
async function moveTo(key: string, target: number): Promise<void> {
  if (applying.value) return;
  const path = pathTo(historyOf(key), target);
  const start = workingSet(key);
  if (path.entries.length === 0 || !start) return;
  const plan = planApply(start, path.entries.map((e) => e.value.step), path.direction);
  const stamp = new Date().toISOString();
  applying.value = true;
  try {
    if (plan.ops.length > 0) await runBatch(historyStatements(plan.ops, stamp));
  } catch (e) {
    console.error("Undo history write failed", e);
    report(key, errorText(e));
    return;
  } finally {
    applying.value = false;
  }
  report(key, null);
  mirror(key, start, plan.work, stamp);
  setHistory(key, moveCursor(historyOf(key), target));
  path.entries.forEach((e, i) => (plan.skipped[i] > 0 ? skipped.set(e.id, plan.skipped[i]) : skipped.delete(e.id)));
  if (plan.skipped.some((n) => n > 0) && !panelOpen.has(key)) unseen.add(key);
  revision.value++;
  const steps = path.entries.map((e) => e.value.step);
  const ids: AppliedIds = {
    activity: [...new Set(steps.flatMap((s) => touchedIds(s, "activity")))],
    member: [...new Set(steps.flatMap((s) => touchedIds(s, "member")))],
  };
  for (const listen of listeners) listen(key, ids);
}

function undo(key: string): Promise<void> {
  return moveTo(key, historyOf(key).cursor - 1);
}

function redo(key: string): Promise<void> {
  return moveTo(key, historyOf(key).cursor + 1);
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
