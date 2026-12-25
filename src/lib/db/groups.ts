import { getDb } from "./client";
import {
  idOf,
  insertReturning,
  patchStatement,
  runBatch,
  sortOrderStatement,
  updateReturning,
  type RowRef,
  type Statement,
} from "./batch";
import {
  MEMBER_TAGS,
  tagStatements,
  tagsColumn,
  withTags,
  type TaggedRow,
} from "./tags";
import type { GroupTemplate, GroupTemplateMember } from "../models/types";
import { nextColour } from "../timeline/colourCycle";
import { GROUP_MAX_ABS_MIN, fitMemberSpan } from "../timeline/group";

const GROUP_COLS = `id, uuid, name, sort_order, updated_at, deleted_at`;
const MEMBER_COLS = `id, uuid, group_id, topic, colour, note, offset_min, duration_min, start_col, end_col, turn_min, start_slot, end_slot, sort_order, updated_at, deleted_at,
  ${tagsColumn(MEMBER_TAGS)}`;

type MemberRow = TaggedRow<GroupTemplateMember>;

export async function listAllGroups(): Promise<GroupTemplate[]> {
  const db = getDb();
  return db.select<GroupTemplate[]>(
    `SELECT ${GROUP_COLS}
     FROM group_templates
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
}

export async function listLiveGroups(): Promise<GroupTemplate[]> {
  const db = getDb();
  return db.select<GroupTemplate[]>(
    `SELECT ${GROUP_COLS}
     FROM group_templates
     WHERE deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
}

export async function getGroupById(id: number): Promise<GroupTemplate | null> {
  const db = getDb();
  const rows = await db.select<GroupTemplate[]>(
    `SELECT ${GROUP_COLS} FROM group_templates WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
}

async function nextGroupSortOrder(): Promise<number> {
  const db = getDb();
  const rows = await db.select<{ m: number | null }[]>(
    `SELECT MAX(sort_order) AS m FROM group_templates WHERE deleted_at IS NULL`,
  );
  return (rows[0]?.m ?? 0) + 1;
}

/** New identities keep the original group's history, members and tag links independent. */
export async function copyGroup(name: string, rows: MemberFields[]): Promise<GroupTemplate> {
  const uuid = crypto.randomUUID();
  const updated_at = new Date().toISOString();
  const sort_order = await nextGroupSortOrder();
  const members = rows.map(row => ({ ...row, uuid: crypto.randomUUID() }));
  await runBatch(insertGroupStatements({ uuid, name, updated_at, deleted_at: null, members }, sort_order));
  const [created] = await getDb().select<GroupTemplate[]>(`SELECT ${GROUP_COLS} FROM group_templates WHERE uuid = $1`, [uuid]);
  return created;
}

export async function createGroup(): Promise<GroupTemplate> {
  const sort = await nextGroupSortOrder();
  return insertReturning<GroupTemplate>(
    {
      sql: `INSERT INTO group_templates (uuid, name, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, NULL)`,
      args: [crypto.randomUUID(), "untitled", sort, new Date().toISOString()],
    },
    GROUP_COLS,
  );
}

export async function updateGroupName(
  id: number,
  name: string,
): Promise<GroupTemplate> {
  const now = new Date().toISOString();
  return updateReturning<GroupTemplate>(
    "group",
    "group_templates",
    GROUP_COLS,
    id,
    patchStatement("group_templates", ["name"], id, { name: name.trim() || "untitled" }, now),
    [],
  );
}

/** The Library's new group order (V3.4 T55), one write; returns the stamp. */
export async function reorderGroups(ids: number[]): Promise<string> {
  const stamp = new Date().toISOString();
  await runBatch([sortOrderStatement("group_templates", ids, stamp)]);
  return stamp;
}

export type GroupDeleteMode = "confirmed" | "ifEmpty";

export async function softDeleteGroup(id: number, mode: GroupDeleteMode = "confirmed"): Promise<boolean> {
  const sql = `UPDATE group_templates SET deleted_at = $1, updated_at = $1
     WHERE id = $2 AND deleted_at IS NULL`;
  const args = [new Date().toISOString(), id];
  if (mode === "ifEmpty") {
    // A member may have been saved since the sandbox last read the group.
    const removed = await getDb().select<{ id: number }[]>(
      `${sql} AND NOT EXISTS (
         SELECT 1 FROM group_template_members WHERE group_id = $2 AND deleted_at IS NULL
       ) RETURNING id`,
      args,
    );
    return removed.length > 0;
  }
  await runBatch([{ sql, args }]);
  return true;
}

export async function listLiveMembers(
  groupId: number,
): Promise<GroupTemplateMember[]> {
  const db = getDb();
  const rows = await db.select<MemberRow[]>(
    `SELECT ${MEMBER_COLS}
     FROM group_template_members
     WHERE group_id = $1 AND deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
    [groupId],
  );
  return withTags(rows);
}

/** Live members of every group (deleted groups included), by group, each group in member order. */
export async function listAllLiveMembers(): Promise<GroupTemplateMember[]> {
  const db = getDb();
  const rows = await db.select<MemberRow[]>(
    `SELECT ${MEMBER_COLS}
     FROM group_template_members
     WHERE deleted_at IS NULL
     ORDER BY group_id ASC, COALESCE(sort_order, id) ASC, id ASC`,
  );
  return withTags(rows);
}

async function nextMemberSortOrder(groupId: number): Promise<number> {
  const db = getDb();
  const rows = await db.select<{ m: number | null }[]>(
    `SELECT MAX(sort_order) AS m FROM group_template_members
     WHERE group_id = $1 AND deleted_at IS NULL`,
    [groupId],
  );
  return (rows[0]?.m ?? 0) + 1;
}

async function lastLiveMemberColour(groupId: number): Promise<string | null> {
  const db = getDb();
  const rows = await db.select<{ colour: string | null }[]>(
    `SELECT colour FROM group_template_members
     WHERE group_id = $1 AND deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) DESC, id DESC
     LIMIT 1`,
    [groupId],
  );
  return rows[0]?.colour ?? null;
}

/** Stamps the live group of a live member (a member edit is a change to its group). */
function touchGroupOf(member: RowRef, stamp: string): Statement {
  return {
    sql: `UPDATE group_templates SET updated_at = $1
     WHERE deleted_at IS NULL AND id = (
       SELECT group_id FROM group_template_members
       WHERE id = ${idOf("group_template_members", member, "$2")} AND deleted_at IS NULL
     )`,
    args: [stamp, member],
  };
}

/** Replace import: delete all groups, their members and member tags. */
export const WIPE_GROUPS: Statement[] = [
  { sql: `DELETE FROM group_template_member_categories`, args: [] },
  { sql: `DELETE FROM group_template_members`, args: [] },
  { sql: `DELETE FROM group_templates`, args: [] },
];

/** What a member is made of: a blank draw, a pomodoro row, a template stamp or an imported member. */
export interface MemberFields {
  topic: string;
  colour: string;
  note: string | null;
  /** Ids, or uuids of categories in the same batch. */
  category_ids: RowRef[];
  offset_min: number;
  duration_min: number;
  /** Station columns and the bend (V3.4 T62); omitted or null = not placed / the middle. */
  start_col?: number | null;
  end_col?: number | null;
  turn_min?: number | null;
  /** Station slots (V3.4 T69); omitted = the centre. */
  start_slot?: number;
  end_slot?: number;
}

/**
 * The one member insert: the row under `group` (id, or uuid in the same batch), then its tags.
 * Topic blank → "untitled". The span stays within the seven-day canvas.
 */
function memberInsertStatements(
  group: RowRef,
  member: MemberFields & { uuid: string },
  sortOrder: number,
  stamp: string,
): Statement[] {
  const span = fitMemberSpan(member.offset_min, member.duration_min);
  // Interactive writes require a live group. A missing id fails the batch via group_id NOT NULL.
  // Import uses a uuid and must also restore the members of deleted groups.
  const parent = typeof group === "number"
    ? "(SELECT id FROM group_templates WHERE id = $2 AND deleted_at IS NULL)"
    : idOf("group_templates", group, "$2");
  return [
    {
      sql: `INSERT INTO group_template_members
        (uuid, group_id, topic, colour, note, offset_min, duration_min, start_col, end_col, turn_min,
         start_slot, end_slot, sort_order, updated_at, deleted_at)
       VALUES ($1, ${parent}, $3, $4, $5, $6, $7, $10, $11, $12, $13, $14, $8, $9, NULL)`,
      args: [
        member.uuid,
        group,
        member.topic.trim() || "untitled",
        member.colour,
        member.note,
        span.offset_min,
        span.duration_min,
        sortOrder,
        stamp,
        member.start_col ?? null,
        member.end_col ?? null,
        member.turn_min ?? null,
        member.start_slot ?? 0,
        member.end_slot ?? 0,
      ],
    },
    ...tagStatements(MEMBER_TAGS, member.uuid, member.category_ids, stamp),
  ];
}

/**
 * Append members to a group in order (rows, tags and one group stamp in one transaction);
 * returns the new rows in member order. A pomodoro is one call of this.
 */
export async function insertMembers(
  groupId: number,
  list: (MemberFields & { category_ids: number[] })[],
): Promise<GroupTemplateMember[]> {
  if (list.length === 0) return [];
  const now = new Date().toISOString();
  const sort = await nextMemberSortOrder(groupId);
  const uuids = list.map(() => crypto.randomUUID());
  await runBatch([
    ...list.flatMap((fields, i) =>
      memberInsertStatements(groupId, { ...fields, uuid: uuids[i] }, sort + i, now),
    ),
    touchGroupOf(uuids[0], now),
  ]);
  const rows = await getDb().select<MemberRow[]>(
    `SELECT ${MEMBER_COLS} FROM group_template_members
     WHERE uuid IN (SELECT value FROM json_each($1))
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
    [JSON.stringify(uuids)],
  );
  return withTags(rows);
}

/** Append one member to a group (row, tags and group stamp in one transaction). */
export async function insertMember(
  groupId: number,
  fields: MemberFields & { category_ids: number[] },
): Promise<GroupTemplateMember> {
  const [row] = await insertMembers(groupId, [fields]);
  return row;
}

/** A blank member ("untitled", next colour in the group) over `span`. */
export async function createMember(
  groupId: number,
  span: { offset_min: number; duration_min: number; start_col?: number | null; end_col?: number | null; start_slot?: number; end_slot?: number },
): Promise<GroupTemplateMember> {
  return insertMember(groupId, {
    topic: "untitled",
    colour: nextColour(await lastLiveMemberColour(groupId)),
    note: null,
    category_ids: [],
    ...span,
  });
}

export interface UpsertGroupInput {
  uuid: string;
  name: string;
  updated_at: string;
  deleted_at: string | null;
  members: (MemberFields & { uuid: string })[];
}

/** One imported member: drop any row with its uuid, then insert it under the group. */
function memberImportStatements(
  groupUuid: string,
  member: UpsertGroupInput["members"][number],
  sortOrder: number,
  stamp: string,
): Statement[] {
  return [
    {
      sql: `DELETE FROM group_template_member_categories WHERE member_id IN
        (SELECT id FROM group_template_members WHERE uuid = $1)`,
      args: [member.uuid],
    },
    { sql: `DELETE FROM group_template_members WHERE uuid = $1`, args: [member.uuid] },
    ...memberInsertStatements(groupUuid, member, sortOrder, stamp),
  ];
}

/** The group's members, in order, written under the group with this uuid. */
function groupMemberStatements(input: UpsertGroupInput): Statement[] {
  return input.members.flatMap((m, i) =>
    memberImportStatements(input.uuid, m, i + 1, input.updated_at),
  );
}

/** Import: insert the group at list position `sortOrder` with all its members; keyed by uuid. */
export function insertGroupStatements(input: UpsertGroupInput, sortOrder: number): Statement[] {
  const name = input.name.trim() || "untitled";
  return [
    {
      sql: `INSERT INTO group_templates (uuid, name, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5)`,
      args: [input.uuid, name, sortOrder, input.updated_at, input.deleted_at],
    },
    ...groupMemberStatements(input),
  ];
}

/** Import: replace the group with this uuid (it keeps its list position) and all its members. */
export function replaceGroupStatements(input: UpsertGroupInput): Statement[] {
  const name = input.name.trim() || "untitled";
  const group = `(SELECT id FROM group_templates WHERE uuid = $1)`;
  return [
    {
      sql: `UPDATE group_templates SET name = $2, updated_at = $3, deleted_at = $4 WHERE uuid = $1`,
      args: [input.uuid, name, input.updated_at, input.deleted_at],
    },
    {
      sql: `DELETE FROM group_template_member_categories WHERE member_id IN
            (SELECT id FROM group_template_members WHERE group_id = ${group})`,
      args: [input.uuid],
    },
    {
      sql: `DELETE FROM group_template_members WHERE group_id = ${group}`,
      args: [input.uuid],
    },
    ...groupMemberStatements(input),
  ];
}

const MEMBER_PATCHABLE = ["topic", "colour", "note", "offset_min", "duration_min", "start_col", "end_col", "turn_min", "start_slot", "end_slot"] as const;

/** A partial edit must fit beside the stored time. Read it inside the same transaction. */
function memberTimePatch(id: number, { offset_min, duration_min }: Partial<MemberFields>): Statement[] {
  if (offset_min === undefined && duration_min === undefined) return [];
  const duration = duration_min !== undefined;
  const column = duration ? "duration_min" : "offset_min";
  const other = duration ? "offset_min" : "duration_min";
  return [{
    sql: `UPDATE group_template_members SET ${column} = MAX(0, $2 - ${other})
          WHERE id = $1 AND deleted_at IS NULL AND offset_min + duration_min > $2`,
    args: [id, GROUP_MAX_ABS_MIN],
  }];
}

/** Patch only the given fields; row, tags and group stamp change in one transaction. */
export async function updateMember(
  id: number,
  patch: {
    topic?: string;
    colour?: string;
    note?: string | null;
    offset_min?: number;
    duration_min?: number;
    start_col?: number | null;
    end_col?: number | null;
    turn_min?: number | null;
    start_slot?: number;
    end_slot?: number;
    category_ids?: number[];
  },
  /** More writes in the same batch, at the same stamp (V3.4 T75: members moved into a freed centre). */
  more: (stamp: string) => Statement[] = () => [],
): Promise<GroupTemplateMember> {
  const now = new Date().toISOString();
  const fields = {
    ...patch,
    topic: patch.topic === undefined ? undefined : patch.topic.trim() || "untitled",
    offset_min: patch.offset_min === undefined ? undefined : Math.min(GROUP_MAX_ABS_MIN, Math.max(0, patch.offset_min)),
    duration_min: patch.duration_min === undefined ? undefined : Math.max(0, patch.duration_min),
  };
  const row = await updateReturning<MemberRow>(
    "member",
    "group_template_members",
    MEMBER_COLS,
    id,
    patchStatement("group_template_members", MEMBER_PATCHABLE, id, fields, now),
    [
      ...memberTimePatch(id, patch),
      ...(patch.category_ids === undefined
        ? []
        : tagStatements(MEMBER_TAGS, id, patch.category_ids, now)),
      touchGroupOf(id, now),
      ...more(now),
    ],
  );
  return withTags([row])[0];
}

/**
 * Sets the given fields of a live member (tags too, when given) and stamps it: an undo or redo
 * writing a step's values back (V3.4 T63). The caller stamps the group (`touchGroupStatement`).
 */
export function memberPatchStatements(
  id: number,
  patch: Parameters<typeof updateMember>[1],
  stamp: string,
): Statement[] {
  const keys = MEMBER_PATCHABLE.filter((k) => patch[k] !== undefined);
  return [
    ...(keys.length > 0 ? [patchStatement("group_template_members", MEMBER_PATCHABLE, id, { ...patch }, stamp)] : []),
    ...(patch.category_ids === undefined ? [] : tagStatements(MEMBER_TAGS, id, patch.category_ids, stamp)),
  ];
}

/** Tombstones a live member (an undone draw, a redone delete; V3.4 T63). */
export function tombstoneMemberStatement(id: number, stamp: string): Statement {
  return {
    sql: `UPDATE group_template_members SET deleted_at = $1, updated_at = $1 WHERE id = $2 AND deleted_at IS NULL`,
    args: [stamp, id],
  };
}

/** Brings a tombstoned member back (V3.4 T63 Q3, Q4). */
export function restoreMemberStatement(id: number, stamp: string): Statement {
  return {
    sql: `UPDATE group_template_members SET deleted_at = NULL, updated_at = $1 WHERE id = $2 AND deleted_at IS NOT NULL`,
    args: [stamp, id],
  };
}

/** Stamps a live group by id (its members changed through the undo history, V3.4 T63). */
export function touchGroupStatement(groupId: number, stamp: string): Statement {
  return {
    sql: `UPDATE group_templates SET updated_at = $1 WHERE id = $2 AND deleted_at IS NULL`,
    args: [stamp, groupId],
  };
}

/** Tombstone a live member and stamp its group, in one transaction; returns the stamp. */
export async function softDeleteMember(id: number, more: (stamp: string) => Statement[] = () => []): Promise<string> {
  const now = new Date().toISOString();
  await runBatch([
    touchGroupOf(id, now), // first, while the member is still live
    {
      sql: `UPDATE group_template_members SET deleted_at = $1, updated_at = $1
     WHERE id = $2 AND deleted_at IS NULL`,
      args: [now, id],
    },
    ...more(now),
  ]);
  return now;
}

/** True when a live member has no station columns yet (V3.4 T62) or a station beside the centre (T75 Q12). */
export async function hasUnsettledMembers(): Promise<boolean> {
  const rows = await getDb().select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM group_template_members WHERE deleted_at IS NULL AND (start_col IS NULL OR start_slot <> 0 OR end_slot <> 0)`,
  );
  return (rows[0]?.n ?? 0) > 0;
}

/** Places an unplaced member straight in `column`; not stamped (V3.4 T62 B2, as for activities). */
export function placeMemberStatement(id: number, column: number): Statement {
  return {
    sql: `UPDATE group_template_members SET start_col = $1, end_col = $1 WHERE id = $2 AND start_col IS NULL`,
    args: [column, id],
  };
}

/** Moves a member's stations into the centre at boot or after an import (V3.4 T75 Q12); not stamped, as placing isn't. */
export function slotMemberStatement(id: number, startSlot: number, endSlot: number, turnMin: number | null): Statement {
  return {
    sql: `UPDATE group_template_members SET start_slot = $1, end_slot = $2, turn_min = $3 WHERE id = $4`,
    args: [startSlot, endSlot, turnMin, id],
  };
}

export async function countLiveMembers(groupId: number): Promise<number> {
  const db = getDb();
  const rows = await db.select<{ n: number }[]>(
    `SELECT COUNT(*) AS n FROM group_template_members
     WHERE group_id = $1 AND deleted_at IS NULL`,
    [groupId],
  );
  return rows[0]?.n ?? 0;
}
