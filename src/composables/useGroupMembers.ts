import { computed, ref } from "vue";
import {
  createMember,
  insertMember,
  insertMembers,
  listLiveMembers,
  softDeleteMember,
  updateMember,
  type MemberFields,
} from "../lib/db/groups";
import type { GroupTemplateMember, Template } from "../lib/models/types";
import { withoutTags } from "../lib/categories/usage";
import { latestMinutes } from "../lib/timeline/group";
import { errorText } from "./listStore";
import { aimAt, memberOccupants, nearestFreeColumn, newLineLanding, partsOf, promotedRows, straightIn } from "../lib/timeline/lineColumns";
import { useGroupTemplates } from "./useGroupTemplates";
import { useTemplates } from "./useTemplates";
import { groupHistory, recordStep } from "./canvasHistory";
import type { RecordOptions } from "./useActivities";
import { endSession, holdStep, registerRowMirror } from "./positionSession";
import { announcePresence, type PresenceChange } from "./rowPresence";
import type { RowChange, StepHint } from "../lib/history/step";
import { movesStation, promotedAfters, promotionWrites } from "./mainLane";

type NewMember = MemberFields & { category_ids: number[] };
type MemberPatch = Parameters<typeof updateMember>[1];
/** The fields a canvas move changes (V3.4 T68). */
type MemberPosition = Partial<Pick<GroupTemplateMember, "offset_min" | "duration_min" | "start_col" | "end_col" | "turn_min" | "start_slot" | "end_slot">>;

/** The members of the group open in the sandbox (one group at a time); every member write goes here. */
const groupId = ref<number | null>(null);
const rows = ref<GroupTemplateMember[]>([]);
/** The last failed member write; the member pane's error line shows it. */
const saveError = ref<string | null>(null);
/** Group end: the latest member end (append point for pomodoro and stamps). */
const end = computed(() => latestMinutes(rows.value));

function sortRows(list: GroupTemplateMember[]): GroupTemplateMember[] {
  return [...list].sort(
    (a, b) => (a.sort_order ?? a.id) - (b.sort_order ?? b.id) || a.id - b.id,
  );
}

/** A member write stamped the group with the row's `updated_at`; tell the groups store. */
function stampOwner(stamp: string) {
  if (groupId.value != null) useGroupTemplates().stampGroups([groupId.value], stamp);
}

function upsert(list: GroupTemplateMember[]) {
  const next = new Map(list.map((r) => [r.id, r]));
  rows.value = sortRows([...rows.value.filter((r) => !next.has(r.id)), ...next.values()]);
  if (list.length > 0) stampOwner(list[0].updated_at);
}

/** Member writes as one step of the open group's history (V3.4 T63). */
function recordRows(changes: { id: number; before: GroupTemplateMember | null; after: GroupTemplateMember | null }[], mergeKey: string | null = null) {
  if (groupId.value == null || changes.length === 0) return;
  recordStep(groupHistory(groupId.value), { rows: changes.map((c) => ({ table: "member" as const, ...c })), plans: [], hint: null }, mergeKey);
}

/** Members entered or left the open group's canvas (V3.4 T70 Q14). */
function announce(change: Partial<PresenceChange>) {
  if (groupId.value != null) announcePresence(groupHistory(groupId.value), change);
}

/** An undo or redo wrote these members (stamped `stamp`, the group too): mirror it (V3.4 T63); the added enter, the dropped leave. */
function mirror(upserts: GroupTemplateMember[], dropIds: number[], stamp: string) {
  const gone = new Set(dropIds);
  const had = new Set(rows.value.map((r) => r.id));
  const change = { entered: upserts.filter((u) => !had.has(u.id)).map((u) => u.id), left: dropIds.filter((id) => had.has(id)) };
  rows.value = sortRows([
    ...rows.value.filter((r) => !gone.has(r.id) && !upserts.some((u) => u.id === r.id)),
    ...upserts,
  ]);
  stampOwner(stamp);
  announce(change);
}

type MemberChange = Extract<RowChange, { table: "member" }>;

/**
 * Members a change left beside an empty centre, moved in (V3.4 T75), as step rows: `next` the open
 * group as it is after the change, `changed` the changed rows as they were and are.
 */
function promotions(next: GroupTemplateMember[], changed: (GroupTemplateMember | null)[]): MemberChange[] {
  return promotedRows(next, changed, (m) => ({ start: m.offset_min, end: m.offset_min + m.duration_min })).map(({ before, after }) => ({
    table: "member",
    id: before.id,
    before,
    after,
  }));
}

registerRowMirror("member", {
  get: (id) => rows.value.find((r) => r.id === id),
  lay: (id, fields) => {
    rows.value = sortRows(rows.value.map((r) => (r.id === id ? ({ ...r, ...fields } as GroupTemplateMember) : r)));
    if (typeof fields.updated_at === "string") stampOwner(fields.updated_at); // the save stamped the group too
  },
  promote: (changes) => promotions(rows.value, changes.flatMap((c) => [c.before, c.after] as (GroupTemplateMember | null)[])),
});

function currentGroup(): number {
  if (groupId.value == null) throw new Error("No group open");
  return groupId.value;
}

/**
 * Reads the group's members when the group changes (reopening the same group reads nothing).
 * The store binds to `id` before the read, so writes never go to a group left behind; a read
 * that returns after another group was opened is dropped (QA-N18).
 */
async function load(id: number): Promise<void> {
  if (groupId.value === id) return;
  groupId.value = id;
  rows.value = [];
  try {
    const list = await listLiveMembers(id);
    if (groupId.value === id) rows.value = list;
  } catch (e) {
    if (groupId.value === id) groupId.value = null; // a failed read can be retried
    throw e;
  }
}

/** Re-reads the open group (after an import wrote around the store). */
async function refresh(): Promise<void> {
  if (groupId.value != null) rows.value = await listLiveMembers(groupId.value);
}

type Placeable = { offset_min: number; duration_min: number; start_col?: number | null; start_slot?: number; end_col?: number | null; end_slot?: number };

/**
 * New members. Drawn, each station lands in the column it was put in, beside what runs there, in the
 * slot it asks for or the free one nearest it; two columns make it turned (V3.4 T69 Q4, Q40; T73 Q2).
 * With no column asked (a stamp, a pomodoro), straight in the leftmost free column (T62 Q15). Each is
 * placed among the ones before it.
 */
function placed<T extends Placeable>(list: T[]): (T & { start_col: number; end_col: number; start_slot: number; end_slot: number })[] {
  const taken = memberOccupants(rows.value);
  return list.map((m) => {
    const span = { start: m.offset_min, end: m.offset_min + m.duration_min };
    const from = m.start_col;
    const place =
      from == null
        ? straightIn(nearestFreeColumn(0, span, taken))
        : newLineLanding(span, aimAt(from, m.start_slot), aimAt(m.end_col ?? from, m.end_slot ?? m.start_slot), taken);
    taken.push(...partsOf({ startAbs: span.start, endAbs: span.end, ...place, turnMin: null }));
    return { ...m, start_col: place.startCol, end_col: place.endCol, start_slot: place.startSlot, end_slot: place.endSlot };
  });
}

/** One new member, saved by `write` once a held move is saved: mirrored, recorded, and entering with its motion. */
async function addOne(write: (groupId: number) => Promise<GroupTemplateMember>): Promise<GroupTemplateMember> {
  await endSession();
  const row = await write(currentGroup());
  upsert([row]);
  recordRows([{ id: row.id, before: null, after: row }]);
  announce({ entered: [row.id] });
  return row;
}

/** A blank member drawn on the canvas, each station in the column it was drawn in (V3.4 T73). */
function create(span: Placeable): Promise<GroupTemplateMember> {
  return addOne((group) => createMember(group, placed([span])[0]));
}

/** One member with given fields (import stamp from a template). */
function insert(fields: NewMember): Promise<GroupTemplateMember> {
  return addOne((group) => insertMember(group, placed([fields])[0]));
}

/** A whole pomodoro, all or nothing; returns the new rows in order. */
async function addPomodoro(list: NewMember[]): Promise<GroupTemplateMember[]> {
  await endSession();
  const added = await insertMembers(currentGroup(), placed(list));
  upsert(added);
  recordRows(added.map((r) => ({ id: r.id, before: null, after: r })));
  announce({ entered: added.map((r) => r.id) });
  return added;
}

async function update(id: number, patch: MemberPatch, opts: RecordOptions = {}): Promise<GroupTemplateMember> {
  await endSession(); // a held move saves first, as its own step (V3.4 T68 rule 7)
  const before = rows.value.find((r) => r.id === id) ?? null;
  const recorded = opts.record !== false && before != null;
  // A recorded station move frees or takes a centre (V3.4 T75 Q9).
  const moved = recorded && movesStation(patch) ? ({ ...before, ...patch } as GroupTemplateMember) : null;
  const promoted = moved ? promotions(rows.value.map((r) => (r.id === id ? moved : r)), [before, moved]) : [];
  const row = await updateMember(id, patch, promotionWrites(promoted));
  upsert([row, ...promotedAfters<GroupTemplateMember>(promoted, row.updated_at)]);
  if (recorded) recordRows([{ id, before, after: row }, ...promoted], opts.mergeKey ?? null);
  return row;
}

/** A canvas move of a member, held (V3.4 T68): shown at once, saved when the user stops moving it. */
function hold(id: number, patch: MemberPosition, hint: StepHint | null = null) {
  holdMany([{ id, patch }], id, hint);
}

/** Several members moved as one (a junction in junction mode, V3.4 T65; CP-31): one step in the session of `ownerId`. */
function holdMany(patches: { id: number; patch: MemberPosition }[], ownerId: number, hint: StepHint | null = null) {
  if (groupId.value == null) return;
  const changes: { table: "member"; id: number; before: GroupTemplateMember; after: GroupTemplateMember }[] = [];
  let next = rows.value;
  for (const { id, patch } of patches) {
    const before = next.find((r) => r.id === id);
    if (!before) continue;
    const after: GroupTemplateMember = { ...before, ...patch };
    next = next.map((r) => (r.id === id ? after : r));
    changes.push({ table: "member", id, before, after });
  }
  if (changes.length === 0) return;
  rows.value = sortRows(next);
  holdStep(groupHistory(groupId.value), `member:${ownerId}`, { rows: changes, plans: [], hint });
}

async function remove(id: number): Promise<void> {
  await endSession();
  const before = rows.value.find((r) => r.id === id) ?? null;
  const promoted = before ? promotions(rows.value.filter((r) => r.id !== id), [before]) : [];
  const stamp = await softDeleteMember(id, promotionWrites(promoted));
  rows.value = rows.value.filter((r) => r.id !== id);
  upsert(promotedAfters<GroupTemplateMember>(promoted, stamp));
  stampOwner(stamp);
  if (before) recordRows([{ id, before, after: null }, ...promoted]);
  announce({ left: [id] });
}

/** Save a member's fields as a new template (the bank). */
async function saveAsTemplate(id: number): Promise<Template> {
  const row = rows.value.find((r) => r.id === id);
  if (!row) throw new Error(`member ${id} not found`);
  return useTemplates().createFrom({
    colour: row.colour,
    topic: row.topic.trim() || "untitled",
    note: row.note?.trim() ? row.note : null,
    category_ids: [...row.category_ids],
  });
}

/** A category delete stripped `ids` from members of these groups (stamped `stamp`); mirror it. */
function dropTags(ids: number[], stamp: string, groupIds: number[]) {
  if (groupId.value != null && groupIds.includes(groupId.value)) {
    rows.value = withoutTags(rows.value, ids, stamp);
  }
}

/** For the component that caught a failed member write: show it once, log it once. */
function showSaveError(e: unknown, what: string) {
  saveError.value = errorText(e);
  console.error(what, e);
}

export function useGroupMembers() {
  return {
    groupId,
    rows,
    end,
    saveError,
    showSaveError,
    load,
    refresh,
    create,
    insert,
    addPomodoro,
    update,
    hold,
    holdMany,
    remove,
    saveAsTemplate,
    dropTags,
    mirror,
  };
}
