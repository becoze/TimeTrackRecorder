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
import { memberOccupants, nearestFreeColumn } from "../lib/timeline/lineColumns";
import { useGroupTemplates } from "./useGroupTemplates";
import { useTemplates } from "./useTemplates";
import { groupHistory, recordStep } from "./canvasHistory";
import type { RecordOptions } from "./useActivities";

type NewMember = MemberFields & { category_ids: number[] };
type MemberPatch = Parameters<typeof updateMember>[1];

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

/** An undo or redo wrote these members (stamped `stamp`, the group too): mirror it (V3.4 T63). */
function mirror(upserts: GroupTemplateMember[], dropIds: number[], stamp: string) {
  const gone = new Set(dropIds);
  rows.value = sortRows([
    ...rows.value.filter((r) => !gone.has(r.id) && !upserts.some((u) => u.id === r.id)),
    ...upserts,
  ]);
  stampOwner(stamp);
}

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

type Placeable = { offset_min: number; duration_min: number; start_col?: number | null };

/**
 * New members, each straight in the column it asks for, nudged to the nearest free one; with
 * none asked, the leftmost free (V3.4 T62 Q15). Each is placed among the ones before it.
 */
function placed<T extends Placeable>(list: T[]): (T & { start_col: number; end_col: number })[] {
  const taken = memberOccupants(rows.value);
  return list.map((m) => {
    const span = { start: m.offset_min, end: m.offset_min + m.duration_min };
    const column = nearestFreeColumn(m.start_col ?? 0, span, taken);
    taken.push({ ...span, columns: [column] });
    return { ...m, start_col: column, end_col: column };
  });
}

/** A blank member drawn on the canvas, in the column it was drawn in (`start_col`). */
async function create(span: Placeable): Promise<GroupTemplateMember> {
  const row = await createMember(currentGroup(), placed([span])[0]);
  upsert([row]);
  recordRows([{ id: row.id, before: null, after: row }]);
  return row;
}

/** One member with given fields (import stamp from a template). */
async function insert(fields: NewMember): Promise<GroupTemplateMember> {
  const row = await insertMember(currentGroup(), placed([fields])[0]);
  upsert([row]);
  recordRows([{ id: row.id, before: null, after: row }]);
  return row;
}

/** A whole pomodoro, all or nothing; returns the new rows in order. */
async function addPomodoro(list: NewMember[]): Promise<GroupTemplateMember[]> {
  const added = await insertMembers(currentGroup(), placed(list));
  upsert(added);
  recordRows(added.map((r) => ({ id: r.id, before: null, after: r })));
  return added;
}

async function update(id: number, patch: MemberPatch, opts: RecordOptions = {}): Promise<GroupTemplateMember> {
  const before = rows.value.find((r) => r.id === id) ?? null;
  const row = await updateMember(id, patch);
  upsert([row]);
  if (opts.record !== false && before) recordRows([{ id, before, after: row }], opts.mergeKey ?? null);
  return row;
}

async function remove(id: number): Promise<void> {
  const before = rows.value.find((r) => r.id === id) ?? null;
  const stamp = await softDeleteMember(id);
  rows.value = rows.value.filter((r) => r.id !== id);
  stampOwner(stamp);
  if (before) recordRows([{ id, before, after: null }]);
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
    remove,
    saveAsTemplate,
    dropTags,
    mirror,
  };
}
