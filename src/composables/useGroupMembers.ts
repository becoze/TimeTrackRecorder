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
import { fitMemberSpan, latestMinutes } from "../lib/timeline/group";
import { errorText } from "./listStore";
import { aimAt, memberOccupants, nearestFreeColumn, newLineLanding, partsOf, promotedRows, straightIn } from "../lib/timeline/lineColumns";
import { useGroupTemplates } from "./useGroupTemplates";
import { useTemplates } from "./useTemplates";
import { groupHistory, recordStep } from "./canvasHistory";
import type { RecordOptions } from "./useActivities";
import { endSession, holdStep, registerRowMirror } from "./positionSession";
import { announcePresence } from "./rowPresence";
import { moveRows, type RowChange, type StepHint } from "../lib/history/step";
import { movesStation, promotedAfters, promotionWrites } from "./mainLane";

type NewMember = MemberFields & { category_ids: number[] };
type MemberPatch = Parameters<typeof updateMember>[1];
/** The fields a canvas move changes (V3.4 T68). */
type MemberPosition = Partial<Pick<GroupTemplateMember, "offset_min" | "duration_min" | "start_col" | "end_col" | "turn_min" | "start_slot" | "end_slot">>;

/** The members of the group open in the sandbox (one group at a time); every member write goes here. */
const groupId = ref<number | null>(null);
const rows = ref<GroupTemplateMember[]>([]);
let pending: Promise<GroupTemplateMember[]> | null = null;
const additions = new Set<{ owner: number | null; done: Promise<unknown> }>();
/** The last failed member write; the member pane's error line shows it. */
const saveError = ref<string | null>(null);
/** Group end: the latest member end (append point for pomodoro and stamps). */
const end = computed(() => latestMinutes(rows.value));

function sortRows(list: GroupTemplateMember[]): GroupTemplateMember[] {
  return [...list].sort(
    (a, b) => (a.sort_order ?? a.id) - (b.sort_order ?? b.id) || a.id - b.id,
  );
}

/** A write belongs to its member's group even if another group has opened. */
function recordRows(changes: { id: number; before: GroupTemplateMember | null; after: GroupTemplateMember | null }[], mergeKey: string | null = null) {
  const owner = changes[0]?.after?.group_id ?? changes[0]?.before?.group_id;
  if (owner == null) return;
  recordStep(groupHistory(owner), { rows: changes.map((c) => ({ table: "member" as const, ...c })), plans: [], hint: null }, mergeKey);
}

/** Always stamp the saved group. Only its own canvas may show the changed members. */
function mirror(owner: number, upserts: GroupTemplateMember[], dropIds: number[], stamp: string) {
  useGroupTemplates().stampGroups([owner], stamp);
  if (groupId.value !== owner) return;
  const gone = new Set(dropIds);
  const had = new Set(rows.value.map((r) => r.id));
  const change = { entered: upserts.filter((u) => !had.has(u.id)).map((u) => u.id), left: dropIds.filter((id) => had.has(id)) };
  const next = new Map(upserts.map((r) => [r.id, r]));
  rows.value = sortRows([...rows.value.filter((r) => !gone.has(r.id) && !next.has(r.id)), ...next.values()]);
  announcePresence(groupHistory(owner), change);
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
  lay: (id, fields, saved) => {
    if (saved && "group_id" in saved && typeof fields.updated_at === "string") {
      useGroupTemplates().stampGroups([saved.group_id], fields.updated_at);
      if (groupId.value !== saved.group_id) return;
    }
    rows.value = sortRows(rows.value.map((r) => (r.id === id ? ({ ...r, ...fields } as GroupTemplateMember) : r)));
  },
  promote: (changes) => promotions(rows.value, changes.flatMap((c) => [c.before, c.after] as (GroupTemplateMember | null)[])),
});

/** Capture the target before waiting for a held move. Use its latest rows if still open. */
async function groupForWrite() {
  const owner = groupId.value;
  if (owner == null) throw new Error("No group open");
  const original = rows.value;
  await endSession();
  return { owner, members: groupId.value === owner ? rows.value : original };
}

/** Only the latest read can change the open group, even if a group was left and reopened. */
async function read(id: number, kind: "open" | "refresh"): Promise<void> {
  const request = listLiveMembers(id);
  pending = request;
  try {
    const list = await request;
    if (pending === request) rows.value = list;
  } catch (e) {
    if (pending === request && kind === "open") groupId.value = null; // allow a retry
    throw e;
  } finally {
    if (pending === request) pending = null;
  }
}

/** Bind before reading. Reopening the same group shares the read or uses its saved result. */
async function load(id: number): Promise<void> {
  if (groupId.value === id) {
    await pending;
    return;
  }
  groupId.value = id;
  rows.value = [];
  await read(id, "open");
}

/** Re-reads the open group (after an import wrote around the store). */
async function refresh(): Promise<void> {
  if (groupId.value != null) await read(groupId.value, "refresh");
}

/** An unread group must never count as an empty group. */
async function pruneIfEmpty(id: number): Promise<boolean> {
  const empty = () => groupId.value === id && !pending && rows.value.length === 0;
  if (!empty()) return false;
  // The first draw, stamp or pomodoro may still be reading its colour or sort order.
  for (const add of additions) {
    if (add.owner !== id) continue;
    await Promise.allSettled([add.done]); // the caller reports any failed write
    if (!empty()) return false;
  }
  const removed = await useGroupTemplates().remove(id, "ifEmpty");
  // If the database disagrees, don't reuse a stale empty list when the group reopens.
  if (!removed && empty()) await refresh();
  return removed;
}

type Placeable = { offset_min: number; duration_min: number; start_col?: number | null; start_slot?: number; end_col?: number | null; end_slot?: number };

/**
 * New members. Drawn, each station lands in the column it was put in, beside what runs there, in the
 * slot it asks for or the free one nearest it; two columns make it turned (V3.4 T69 Q4, Q40; T73 Q2).
 * With no column asked (a stamp, a pomodoro), straight in the leftmost free column (T62 Q15). Each is
 * placed among the ones before it.
 */
function placed<T extends Placeable>(list: T[], members: GroupTemplateMember[]): (T & { start_col: number; end_col: number; start_slot: number; end_slot: number })[] {
  const taken = memberOccupants(members);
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

/** Drawing, stamping and Pomodoro each create one history step. */
function recordAddition(result: GroupTemplateMember | GroupTemplateMember[]) {
  const added = Array.isArray(result) ? result : [result];
  if (!added.length) return;
  mirror(added[0].group_id, added, [], added[0].updated_at);
  recordRows(added.map((r) => ({ id: r.id, before: null, after: r })));
}

/** Track additions from the moment the user starts them, before the first database call. */
async function add<T extends GroupTemplateMember | GroupTemplateMember[]>(
  write: (owner: number, members: GroupTemplateMember[]) => Promise<T>,
): Promise<T> {
  const job = { owner: groupId.value, done: groupForWrite().then(({ owner, members }) => write(owner, members)) };
  additions.add(job);
  try {
    const result = await job.done;
    recordAddition(result);
    return result;
  } finally {
    additions.delete(job);
  }
}

/** A blank member drawn on the canvas, each station in the column it was drawn in (V3.4 T73). */
function create(span: Placeable): Promise<GroupTemplateMember> {
  return add((owner, members) => createMember(owner, placed([span], members)[0]));
}

/** One member with given fields (import stamp from a template). */
function insert(fields: NewMember): Promise<GroupTemplateMember> {
  return add((owner, members) => insertMember(owner, placed([fields], members)[0]));
}

/** A whole pomodoro, all or nothing; returns the new rows in order. */
function addPomodoro(list: NewMember[]): Promise<GroupTemplateMember[]> {
  return add((owner, members) => insertMembers(owner, placed(list, members)));
}

async function update(id: number, patch: MemberPatch, opts: RecordOptions = {}): Promise<GroupTemplateMember> {
  const { members } = await groupForWrite();
  const before = members.find((r) => r.id === id) ?? null;
  const recorded = opts.record !== false && before != null;
  // A recorded station move frees or takes a centre (V3.4 T75 Q9).
  const moved = recorded && movesStation(patch) ? { ...before, ...patch } : null;
  if (moved && patch.duration_min !== undefined) Object.assign(moved, fitMemberSpan(moved.offset_min, moved.duration_min));
  const promoted = moved ? promotions(members.map((r) => (r.id === id ? moved : r)), [before, moved]) : [];
  const row = await updateMember(id, patch, promotionWrites(promoted));
  // The returned row already includes its own promotion and its final saved duration.
  const neighbours = promoted.filter((change) => change.id !== id);
  mirror(row.group_id, [row, ...promotedAfters<GroupTemplateMember>(neighbours, row.updated_at)], [], row.updated_at);
  if (recorded) recordRows([{ id, before, after: row }, ...neighbours], opts.mergeKey ?? null);
  return row;
}

/** A canvas move of a member, held (V3.4 T68): shown at once, saved when the user stops moving it. */
function hold(id: number, patch: MemberPosition, hint: StepHint | null = null) {
  holdMany([{ id, patch }], id, hint);
}

/** Several members moved as one (a junction in junction mode, V3.4 T65; CP-31): one step in the session of `ownerId`. */
function holdMany(patches: { id: number; patch: MemberPosition }[], ownerId: number, hint: StepHint | null = null) {
  if (groupId.value == null) return;
  const { next, changes } = moveRows("member", rows.value, patches);
  if (!changes.length) return;
  rows.value = sortRows(next);
  holdStep(groupHistory(groupId.value), `member:${ownerId}`, { rows: changes, plans: [], hint });
}

async function remove(id: number): Promise<void> {
  const { owner, members } = await groupForWrite();
  const before = members.find((r) => r.id === id) ?? null;
  const promoted = before ? promotions(members.filter((r) => r.id !== id), [before]) : [];
  const stamp = await softDeleteMember(id, promotionWrites(promoted));
  mirror(owner, promotedAfters<GroupTemplateMember>(promoted, stamp), [id], stamp);
  if (before) recordRows([{ id, before, after: null }, ...promoted]);
}

/** Save a member's fields as a new template (the bank). */
async function saveAsTemplate(id: number): Promise<Template> {
  const row = rows.value.find((r) => r.id === id);
  if (!row) throw new Error(`member ${id} not found`);
  return useTemplates().createFrom({
    duration_min: row.duration_min || null,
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
    pruneIfEmpty,
    create,
    insert,
    addPomodoro,
    preview: (list: NewMember[]) => placed(list, rows.value),
    update,
    hold,
    holdMany,
    remove,
    saveAsTemplate,
    dropTags,
    mirror,
  };
}
