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
import { DOING_END, canStartDoing, hasStarted } from "../lib/timeline/doing";
import { errorText, listStore } from "./listStore";
import { activityOccupants, aimAt, epochSpan, nearestFreeColumn, newLineLanding, straightIn } from "../lib/timeline/lineColumns";
import { HOME_HISTORY, forgetDraw, recordStep } from "./canvasHistory";
import { endSession, holdStep, registerRowMirror } from "./positionSession";
import { announcePresence } from "./rowPresence";
import type { StepHint } from "../lib/history/step";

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
/** The last failed activity write; the editor's error line shows it (cleared on selection change). */
const saveError = ref<string | null>(null);

const selected = computed(
  () => activities.value.find((a) => a.id === selectedId.value) ?? null,
);

registerRowMirror("activity", {
  get: (id) => activities.value.find((a) => a.id === id),
  lay: (id, fields) => {
    activities.value = sortActivities(activities.value.map((a) => (a.id === id ? ({ ...a, ...fields } as ActivityObject) : a)));
  },
});

/** One activity's write as a Home history step (V3.4 T63); `mergeKey` makes it part of a burst. */
function recordRow(id: number, before: ActivityObject | null, after: ActivityObject | null, mergeKey: string | null = null) {
  recordStep(HOME_HISTORY, { rows: [{ table: "activity", id, before, after }], plans: [], hint: null }, mergeKey);
}

/** For the component that caught a failed activity write: show it once, log it once. */
function showSaveError(e: unknown, what: string) {
  saveError.value = errorText(e);
  console.error(what, e);
}

/**
 * Leave selection; hard-delete brand-new empty untitled (never intentionally
 * saved). Any update() clears justCreatedId so later Delete is soft.
 */
async function leaveSelection() {
  const id = selectedId.value;
  if (id == null) return;

  const ao = activities.value.find((a) => a.id === id);
  const shouldDiscard =
    justCreatedId.value === id && ao != null && isDiscardable(ao);

  selectedId.value = null;
  if (justCreatedId.value === id) justCreatedId.value = null;

  if (shouldDiscard) {
    try {
      await hardDeleteActivity(id);
      activities.value = activities.value.filter((a) => a.id !== id);
      announcePresence(HOME_HISTORY, { left: [id] });
      forgetDraw(HOME_HISTORY, "activity", id); // never intentionally made, so nothing to undo (T63 Q3)
    } catch (e) {
      // Logged only, by rule (QA-N20, like gesture creates in CQ-2.5): nothing is selected to show
      // it on, and the empty "untitled" row stays on the canvas, where it can be deleted.
      console.error("Silent hard-discard failed", e);
    }
  }
}

async function dismiss() {
  await leaveSelection();
}

async function select(id: number | null) {
  if (id === selectedId.value) return;
  await leaveSelection();
  selectedId.value = id;
}

/**
 * A new activity. Drawn, each station lands in the column it was put in, beside what runs there, in
 * the slot it asks for or the free one nearest it, or the nearest column with room; two columns make
 * it turned (V3.4 T69 Q4, Q40; T73 Q2). With no column asked (Mark now, Doing now), straight in the
 * leftmost free column (T62 Q15). It enters the canvas with its motion (T73 Q2b, Q3, Q15).
 */
async function create(input: CreateActivityInput): Promise<ActivityObject> {
  await endSession();
  await leaveSelection();
  const span = epochSpan(input.start_at, input.end_at);
  const others = activityOccupants(activities.value);
  const from = input.start_col;
  const place =
    from == null
      ? straightIn(nearestFreeColumn(0, span, others))
      : newLineLanding(span, aimAt(from, input.start_slot), aimAt(input.end_col ?? from, input.end_slot ?? input.start_slot), others);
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
  const row = await updateActivity(id, patch);
  if (opts.record !== false && before) recordRow(id, before, row, opts.mergeKey ?? null);
  activities.value = sortActivities(
    activities.value.map((a) => (a.id === id ? row : a)),
  );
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
    const after: ActivityObject = { ...before, ...patch };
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
  // A turned Line keeps its bend where it is: an empty turn_min means "the middle", which would
  // creep down as the Doing grows (V3.4 T62 Q33b).
  const keepBend =
    ao && ao.start_col != null && ao.end_col != null && ao.start_col !== ao.end_col && ao.turn_min == null
      ? { turn_min: Math.round((Date.parse(ao.end_at) - Date.parse(ao.start_at)) / 120_000) }
      : {};
  return update(id, { end_at: DOING_END, ...keepBend }, { record: false });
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
  announcePresence(HOME_HISTORY, { left });
}

/** Confirmed delete — soft tombstone + drop from list + clear selection. */
async function remove(id: number): Promise<void> {
  await endSession();
  const before = activities.value.find((a) => a.id === id) ?? null;
  await softDeleteActivity(id);
  dropRows([id]);
  if (before) recordRow(id, before, null);
}

export function useActivities() {
  return {
    activities,
    selectedId,
    justCreatedId,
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
