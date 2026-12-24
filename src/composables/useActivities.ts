import { computed, ref } from "vue";
import {
  createActivity,
  hardDeleteActivity,
  listActivities,
  softDeleteActivity,
  updateActivity,
  type CreateActivityInput,
  type UpdateActivityInput,
} from "../lib/db/activities";
import type { ActivityObject } from "../lib/models/types";
import { withoutTags } from "../lib/categories/usage";
import { DOING_END, canStartDoing, hasStarted, isDoingEnd, keptBend } from "../lib/timeline/doing";
import { errorText, listStore } from "./listStore";
import { activityOccupants, aimAt, epochSpan, joinedLanding, nearestFreeColumn, newLineLanding, promotedRows, straightIn, type Occupant } from "../lib/timeline/lineColumns";
import { HOME_HISTORY, forgetDraw, recordStep } from "./canvasHistory";
import { endSession, holdStep, registerRowMirror } from "./positionSession";
import { announcePresence } from "./rowPresence";
import type { RowChange, StepHint } from "../lib/history/step";
import { movesStation, promotedAfters, promotionWrites } from "./mainLane";

/** The fields a canvas move changes: a station's time or column, the bend (V3.4 T68). */
export type PositionPatch = Partial<Pick<ActivityObject, "start_at" | "end_at" | "start_col" | "end_col" | "turn_min" | "start_slot" | "end_slot">>;

function isDiscardable(ao: ActivityObject): boolean {
  const topic = (ao.topic ?? "").trim().toLowerCase();
  const note = (ao.note ?? "").trim();
  return topic === "untitled" && note.length === 0;
}

function sortActivities(list: ActivityObject[]): ActivityObject[] {
  return [...list].sort((a, b) =>
    a.start_at === b.start_at
      ? a.id - b.id
      : a.start_at.localeCompare(b.start_at),
  );
}

const {
  rows: activities,
  loading,
  error,
  refresh,
  load,
} = listStore(listActivities, "activities");
const selectedId = ref<number | null>(null);
const justCreatedId = ref<number | null>(null);
/** A first name typed in Activities. Only the new, selected row can own it. */
const newName = ref<{ id: number; topic: string; saving?: Promise<boolean> } | null>(null);
/** The last failed activity write; the editor's error line shows it (cleared on selection change). */
const saveError = ref<string | null>(null);

const selected = computed(
  () => activities.value.find((a) => a.id === selectedId.value) ?? null,
);

/**
 * Activities a change left beside an empty centre, moved in (V3.4 T75), as step rows: `next` Home as
 * it is after the change, `changed` the changed rows as they were and are.
 */
function promotions(next: ActivityObject[], changed: (ActivityObject | null)[]): RowChange[] {
  const now = new Date();
  return promotedRows(next, changed, (r) => epochSpan(r.start_at, r.end_at, now)).map(({ before, after }) => ({ table: "activity", id: before.id, before, after }));
}

registerRowMirror("activity", {
  get: (id) => activities.value.find((a) => a.id === id),
  lay: (id, fields) => {
    activities.value = sortActivities(activities.value.map((a) => (a.id === id ? ({ ...a, ...fields } as ActivityObject) : a)));
  },
  promote: (changes) => promotions(activities.value, changes.flatMap((c) => [c.before, c.after] as (ActivityObject | null)[])),
});

/** One activity's write as a Home history step (V3.4 T63), with the rows it moved into a centre (T75); `mergeKey` makes it part of a burst. */
function recordRow(id: number, before: ActivityObject | null, after: ActivityObject | null, mergeKey: string | null = null, promoted: RowChange[] = []) {
  recordStep(HOME_HISTORY, { rows: [{ table: "activity", id, before, after }, ...promoted], plans: [], hint: null }, mergeKey);
}

/** Lays rows a write also changed (the promoted, at its stamp) onto the store. */
function layRows(rows: ActivityObject[]) {
  if (rows.length === 0) return;
  const next = new Map(rows.map((r) => [r.id, r]));
  activities.value = sortActivities(activities.value.map((a) => next.get(a.id) ?? a));
}

/** For the component that caught a failed activity write: show it once, log it once. */
function showSaveError(e: unknown, what: string) {
  saveError.value = errorText(e);
  console.error(what, e);
}

function beginName(id: number) {
  if (id === selectedId.value && id === justCreatedId.value) newName.value = { id, topic: "" };
}

/** Blur and the click that changes selection must wait for the same write before checking for discard. */
async function finishName() {
  const draft = newName.value;
  if (!draft) return true;
  const topic = draft.topic.trim();
  if (!topic) {
    newName.value = null;
    return true;
  }
  if (draft.saving) return draft.saving;
  saveError.value = null;
  draft.saving = update(draft.id, { topic }).then(() => {
    if (newName.value === draft) newName.value = null;
    return true;
  }, (e: unknown) => {
    draft.saving = undefined;
    showSaveError(e, "Activity name save failed");
    return false;
  });
  return draft.saving;
}

/**
 * Leave selection; hard-delete brand-new empty untitled (never intentionally
 * saved). Any update() clears justCreatedId so later Delete is soft.
 */
async function leaveSelection() {
  const id = selectedId.value;
  if (id == null) return true;
  if (newName.value && !(await finishName())) return false;
  if (selectedId.value !== id) return false;

  const ao = activities.value.find((a) => a.id === id);
  const shouldDiscard =
    justCreatedId.value === id && ao != null && isDiscardable(ao);

  selectedId.value = null;
  if (justCreatedId.value === id) justCreatedId.value = null;

  if (shouldDiscard) {
    try {
      // Its centre freed (V3.4 T75 Q9): written with it, unrecorded like the discard itself.
      const promoted = promotions(activities.value.filter((a) => a.id !== id), [ao]);
      const stamp = await hardDeleteActivity(id, promotionWrites(promoted));
      activities.value = activities.value.filter((a) => a.id !== id);
      layRows(promotedAfters(promoted, stamp));
      announcePresence(HOME_HISTORY, { left: [id] });
      forgetDraw(HOME_HISTORY, "activity", id); // never intentionally made, so nothing to undo (T63 Q3)
    } catch (e) {
      // Logged only, by rule (QA-N20, like gesture creates in CQ-2.5): nothing is selected to show
      // it on, and the empty "untitled" row stays on the canvas, where it can be deleted.
      console.error("Silent hard-discard failed", e);
    }
  }
  return true;
}

async function dismiss() {
  await leaveSelection();
}

async function select(id: number | null) {
  if (id === selectedId.value) return;
  if (await leaveSelection()) selectedId.value = id;
}

/** Where a drawn Line lands, or one put between two stations. */
function drawnPlace(input: CreateActivityInput, from: number, span: { start: number; end: number }, others: Occupant[], joined: boolean) {
  const start = { col: from, slot: input.start_slot ?? 0 };
  const end = { col: input.end_col ?? from, slot: input.end_slot ?? start.slot };
  if (joined) return joinedLanding(span, start, end, others);
  return newLineLanding(span, aimAt(start.col, start.slot), aimAt(end.col, end.slot), others);
}

/**
 * A new activity. Drawn, each station lands in the column it was put in, beside what runs there, in
 * the slot it asks for or the free one nearest it, or the nearest column with room; two columns make
 * it turned (V3.4 T69 Q4, Q40; T73 Q2). With no column asked (Mark now, Doing now), straight in the
 * leftmost free column (T62 Q15). `joined`: put between two stations (a gap ghost's click, T80 Q12),
 * each end stays in the slot asked for. It enters the canvas with its motion (T73 Q2b, Q3, Q15).
 */
async function create(input: CreateActivityInput, { joined = false } = {}): Promise<ActivityObject> {
  await endSession();
  if (!(await leaveSelection())) throw new Error("Could not leave the current activity");
  const span = epochSpan(input.start_at, input.end_at);
  const others = activityOccupants(activities.value);
  const place = input.start_col == null ? straightIn(nearestFreeColumn(0, span, others)) : drawnPlace(input, input.start_col, span, others, joined);
  const row = await createActivity({ ...input, start_col: place.startCol, end_col: place.endCol, start_slot: place.startSlot, end_slot: place.endSlot });
  activities.value = sortActivities([...activities.value, row]);
  recordRow(row.id, null, row);
  justCreatedId.value = row.id;
  selectedId.value = row.id;
  announcePresence(HOME_HISTORY, { entered: [row.id] });
  return row;
}

/** How a write enters the history: not at all (Doing, T63 Q1), or merged by key into a burst (Q5). */
export interface RecordOptions {
  record?: boolean;
  mergeKey?: string;
}

async function update(
  id: number,
  patch: UpdateActivityInput,
  opts: RecordOptions = {},
): Promise<ActivityObject> {
  await endSession(); // a held move saves first, as its own step (V3.4 T68 rule 7)
  const before = activities.value.find((a) => a.id === id) ?? null;
  const recorded = opts.record !== false && before != null;
  // A recorded station move frees or takes a centre (V3.4 T75 Q9); Doing's own writes record nothing.
  const moved = recorded && movesStation(patch) ? ({ ...before, ...patch } as ActivityObject) : null;
  const promoted = moved ? promotions(activities.value.map((a) => (a.id === id ? moved : a)), [before, moved]) : [];
  const row = await updateActivity(id, patch, promotionWrites(promoted));
  if (recorded) recordRow(id, before, row, opts.mergeKey ?? null, promoted);
  activities.value = sortActivities(
    activities.value.map((a) => (a.id === id ? row : a)),
  );
  layRows(promotedAfters(promoted, row.updated_at));
  // First intentional edit → keep on dismiss; editor Delete uses soft-delete.
  if (justCreatedId.value === id) justCreatedId.value = null;
  return row;
}

/**
 * A canvas move, held (V3.4 T68): the store shows it at once; the position session saves it when the
 * user stops moving this activity. Like a saved move, it keeps a new "untitled" (no silent discard).
 */
function hold(id: number, patch: PositionPatch, hint: StepHint | null = null) {
  holdMany([{ id, patch }], id, hint);
}

/**
 * Several activities moved as one (a junction in junction mode, V3.4 T65; CP-31): one step in the
 * session of `ownerId`, the selected one.
 */
function holdMany(patches: { id: number; patch: PositionPatch }[], ownerId: number, hint: StepHint | null = null) {
  const changes: { table: "activity"; id: number; before: ActivityObject; after: ActivityObject }[] = [];
  let next = activities.value;
  for (const { id, patch } of patches) {
    const before = next.find((a) => a.id === id);
    if (!before) continue;
    const moved: ActivityObject = { ...before, ...patch };
    // A running Doing turned by any canvas move keeps its bend (V3.4 T74 Q18): in the step, so redo writes it.
    const after: ActivityObject = isDoingEnd(moved.end_at) ? { ...moved, ...keptBend(moved, Date.now()) } : moved;
    next = next.map((a) => (a.id === id ? after : a));
    changes.push({ table: "activity", id, before, after });
    if (justCreatedId.value === id) justCreatedId.value = null;
  }
  if (changes.length === 0) return;
  activities.value = sortActivities(next);
  holdStep(HOME_HISTORY, `activity:${ownerId}`, { rows: changes, plans: [], hint });
}

/**
 * Doing: the activity runs until stopped (open end). The caller states plan membership (the
 * plans store depends on this one, not the reverse); `canStartDoing` decides (QA-N19).
 */
async function startDoing(id: number, opts: { inPlan: boolean }): Promise<ActivityObject> {
  const ao = activities.value.find((a) => a.id === id);
  if (ao && !canStartDoing(ao, opts)) {
    throw new Error(opts.inPlan ? "A plan member can't be Doing" : "A future activity can't be Doing");
  }
  // A turned Line keeps its bend where it is, the middle up to its stored end (V3.4 T62 Q33b).
  return update(id, { end_at: DOING_END, ...(ao && keptBend(ao, Date.parse(ao.end_at))) }, { record: false });
}

/** Stop Doing: the activity ends now; one that hasn't started yet becomes a Dot at its start. */
function stopDoing(id: number): Promise<ActivityObject> {
  const ao = activities.value.find((a) => a.id === id);
  const end = ao && !hasStarted(ao.start_at) ? ao.start_at : new Date().toISOString();
  return update(id, { end_at: end }, { record: false });
}

/** A category delete stripped `ids` in the DB (stamped `stamp`); mirror it without a reload. */
function dropTags(ids: number[], stamp: string) {
  activities.value = withoutTags(activities.value, ids, stamp);
}

/** Rows another store wrote (plan insert / shift, an undo or redo): replace by id or add; the added enter. */
function upsertRows(rows: ActivityObject[]) {
  const next = new Map(rows.map((r) => [r.id, r]));
  const kept = activities.value.filter((a) => !next.has(a.id));
  const had = new Set(activities.value.map((a) => a.id));
  const entered = [...next.keys()].filter((id) => !had.has(id));
  activities.value = sortActivities([...kept, ...next.values()]);
  announcePresence(HOME_HISTORY, { entered });
}

/** Rows deleted elsewhere or here: drop them and any selection on them; the dropped leave. */
function dropRows(ids: number[]) {
  const gone = new Set(ids);
  const left = activities.value.filter((a) => gone.has(a.id)).map((a) => a.id);
  activities.value = activities.value.filter((a) => !gone.has(a.id));
  if (selectedId.value != null && gone.has(selectedId.value)) selectedId.value = null;
  if (justCreatedId.value != null && gone.has(justCreatedId.value)) justCreatedId.value = null;
  if (newName.value && gone.has(newName.value.id)) newName.value = null;
  announcePresence(HOME_HISTORY, { left });
}

/** Confirmed delete — soft tombstone + drop from list + clear selection. */
async function remove(id: number): Promise<void> {
  await endSession();
  const before = activities.value.find((a) => a.id === id) ?? null;
  const promoted = before ? promotions(activities.value.filter((a) => a.id !== id), [before]) : [];
  const stamp = await softDeleteActivity(id, promotionWrites(promoted));
  dropRows([id]);
  layRows(promotedAfters(promoted, stamp));
  if (before) recordRow(id, before, null, null, promoted);
}

export function useActivities() {
  return {
    activities,
    selectedId,
    justCreatedId,
    newName,
    beginName,
    finishName,
    selected,
    loading,
    error,
    saveError,
    showSaveError,
    load,
    refresh,
    create,
    select,
    dismiss,
    update,
    hold,
    holdMany,
    startDoing,
    stopDoing,
    remove,
    dropTags,
    upsertRows,
    dropRows,
  };
}
