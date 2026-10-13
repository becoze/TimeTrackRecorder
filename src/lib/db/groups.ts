import { getDb } from "./client";
import { idOf, runBatch, type RowRef, type Statement } from "./batch";
import type { GroupTemplate, GroupTemplateMember } from "../models/types";
import { nextColour } from "../timeline/colourCycle";

const GROUP_COLS = `id, uuid, name, sort_order, updated_at, deleted_at`;
const MEMBER_COLS = `id, uuid, group_id, topic, colour, note, offset_min, duration_min, sort_order, updated_at, deleted_at`;

type MemberRow = Omit<GroupTemplateMember, "category_ids">;

async function attachMemberCategoryIds(
  rows: MemberRow[],
): Promise<GroupTemplateMember[]> {
  if (rows.length === 0) return [];
  const db = getDb();
  const joins = await db.select<{ member_id: number; category_id: number }[]>(
    `SELECT member_id, category_id FROM group_template_member_categories
     ORDER BY member_id ASC, sort_order ASC, category_id ASC`,
  );
  const map = new Map<number, number[]>();
  for (const j of joins) {
    const list = map.get(j.member_id) ?? [];
    list.push(j.category_id);
    map.set(j.member_id, list);
  }
  return rows.map((r) => ({ ...r, category_ids: map.get(r.id) ?? [] }));
}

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

export async function getGroupByUuid(
  uuid: string,
): Promise<GroupTemplate | null> {
  const db = getDb();
  const rows = await db.select<GroupTemplate[]>(
    `SELECT ${GROUP_COLS} FROM group_templates WHERE uuid = $1`,
    [uuid],
  );
  return rows[0] ?? null;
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

export async function createGroup(): Promise<GroupTemplate> {
  const db = getDb();
  const now = new Date().toISOString();
  const uuid = crypto.randomUUID();
  const sort = await nextGroupSortOrder();
  await db.execute(
    `INSERT INTO group_templates (uuid, name, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, NULL)`,
    [uuid, "untitled", sort, now],
  );
  const row = await getGroupByUuid(uuid);
  if (!row) throw new Error("createGroup: row missing after insert");
  return row;
}

export async function updateGroupName(
  id: number,
  name: string,
): Promise<GroupTemplate> {
  const current = await getGroupById(id);
  if (!current || current.deleted_at) {
    throw new Error(`group ${id} not found`);
  }
  const next = name.trim() || "untitled";
  const now = new Date().toISOString();
  const db = getDb();
  await db.execute(
    `UPDATE group_templates SET name = $1, updated_at = $2
     WHERE id = $3 AND deleted_at IS NULL`,
    [next, now, id],
  );
  const row = await getGroupById(id);
  if (!row) throw new Error(`group ${id} missing after update`);
  return row;
}

export async function softDeleteGroup(id: number): Promise<void> {
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute(
    `UPDATE group_templates SET deleted_at = $1, updated_at = $1
     WHERE id = $2 AND deleted_at IS NULL`,
    [now, id],
  );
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
  return attachMemberCategoryIds(rows);
}

export async function getMemberById(
  id: number,
): Promise<GroupTemplateMember | null> {
  const db = getDb();
  const rows = await db.select<MemberRow[]>(
    `SELECT ${MEMBER_COLS} FROM group_template_members WHERE id = $1`,
    [id],
  );
  const hydrated = await attachMemberCategoryIds(rows);
  return hydrated[0] ?? null;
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

/** Statements that replace a member's tags (pick order) and stamp it. */
function memberTagStatements(
  member: RowRef,
  categories: RowRef[],
  stamp: string,
): Statement[] {
  const m = idOf("group_template_members", member, "$1");
  return [
    {
      sql: `DELETE FROM group_template_member_categories WHERE member_id = ${m}`,
      args: [member],
    },
    ...[...new Set(categories)].map((category, i) => ({
      sql: `INSERT INTO group_template_member_categories (member_id, category_id, sort_order)
            VALUES (${m}, ${idOf("categories", category, "$2")}, $3)`,
      args: [member, category, i + 1],
    })),
    {
      sql: `UPDATE group_template_members SET updated_at = $2 WHERE id = ${m}`,
      args: [member, stamp],
    },
  ];
}

/** Replace a member's tags (pick order); stamps updated_at (default now). One transaction. */
export async function setMemberCategories(
  memberId: number,
  categoryIds: number[],
  updatedAt?: string,
): Promise<void> {
  await runBatch(
    memberTagStatements(
      memberId,
      categoryIds,
      updatedAt ?? new Date().toISOString(),
    ),
  );
}

/** Replace import: delete all groups, their members and member tags. */
export const WIPE_GROUPS: Statement[] = [
  { sql: `DELETE FROM group_template_member_categories`, args: [] },
  { sql: `DELETE FROM group_template_members`, args: [] },
  { sql: `DELETE FROM group_templates`, args: [] },
];

export async function createMember(
  groupId: number,
  span: { offset_min: number; duration_min: number },
): Promise<GroupTemplateMember> {
  const db = getDb();
  const now = new Date().toISOString();
  const uuid = crypto.randomUUID();
  const colour = nextColour(await lastLiveMemberColour(groupId));
  const sort = await nextMemberSortOrder(groupId);
  const offset = Math.max(0, span.offset_min);
  const duration = Math.max(0, span.duration_min);
  await db.execute(
    `INSERT INTO group_template_members
      (uuid, group_id, topic, colour, note, offset_min, duration_min, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, NULL, $5, $6, $7, $8, NULL)`,
    [uuid, groupId, "untitled", colour, offset, duration, sort, now],
  );
  const inserted = await db.select<{ id: number }[]>(
    `SELECT id FROM group_template_members WHERE uuid = $1`,
    [uuid],
  );
  const row = await getMemberById(inserted[0]?.id ?? 0);
  if (!row) throw new Error("createMember: row missing after insert");
  await touchGroup(groupId, now);
  return row;
}

export async function createMemberFromBank(
  groupId: number,
  bank: {
    topic: string;
    colour: string;
    note: string | null;
    category_ids: number[];
  },
  span: { offset_min: number; duration_min: number },
): Promise<GroupTemplateMember> {
  const db = getDb();
  const now = new Date().toISOString();
  const uuid = crypto.randomUUID();
  const sort = await nextMemberSortOrder(groupId);
  const offset = Math.max(0, span.offset_min);
  const duration = Math.max(0, span.duration_min);
  const topic = bank.topic.trim() || "untitled";
  await db.execute(
    `INSERT INTO group_template_members
      (uuid, group_id, topic, colour, note, offset_min, duration_min, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, NULL)`,
    [uuid, groupId, topic, bank.colour, bank.note, offset, duration, sort, now],
  );
  const inserted = await db.select<{ id: number }[]>(
    `SELECT id FROM group_template_members WHERE uuid = $1`,
    [uuid],
  );
  const id = inserted[0]?.id ?? 0;
  if (bank.category_ids.length > 0) {
    await setMemberCategories(id, bank.category_ids, now);
  }
  await touchGroup(groupId, now);
  const row = await getMemberById(id);
  if (!row) throw new Error("createMemberFromBank: row missing after insert");
  return row;
}

export interface UpsertGroupInput {
  uuid: string;
  name: string;
  updated_at: string;
  deleted_at: string | null;
  members: {
    uuid: string;
    topic: string;
    colour: string;
    note: string | null;
    /** Ids, or uuids of categories in the same batch. */
    category_ids: RowRef[];
    offset_min: number;
    duration_min: number;
  }[];
}

/** One imported member: drop any row with its uuid, insert it under the group, then its tags. */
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
    {
      sql: `INSERT INTO group_template_members
        (uuid, group_id, topic, colour, note, offset_min, duration_min, sort_order, updated_at, deleted_at)
       VALUES ($1, (SELECT id FROM group_templates WHERE uuid = $2), $3, $4, $5, $6, $7, $8, $9, NULL)`,
      args: [
        member.uuid,
        groupUuid,
        member.topic.trim() || "untitled",
        member.colour,
        member.note,
        member.offset_min,
        member.duration_min,
        sortOrder,
        stamp,
      ],
    },
    ...memberTagStatements(member.uuid, member.category_ids, stamp),
  ];
}

/**
 * Import: insert the group (or replace it when `exists`, keeping its list position)
 * with all its members; keyed by uuid. `sortOrder` is used on insert only.
 */
export function groupImportStatements(
  input: UpsertGroupInput,
  exists: boolean,
  sortOrder: number,
): Statement[] {
  const name = input.name.trim() || "untitled";
  const group = `(SELECT id FROM group_templates WHERE uuid = $1)`;
  const head: Statement[] = exists
    ? [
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
      ]
    : [
        {
          sql: `INSERT INTO group_templates (uuid, name, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5)`,
          args: [input.uuid, name, sortOrder, input.updated_at, input.deleted_at],
        },
      ];
  return [
    ...head,
    ...input.members.flatMap((m, i) =>
      memberImportStatements(input.uuid, m, i + 1, input.updated_at),
    ),
  ];
}

export async function updateMember(
  id: number,
  patch: {
    topic?: string;
    colour?: string;
    note?: string | null;
    offset_min?: number;
    duration_min?: number;
    category_ids?: number[];
  },
): Promise<GroupTemplateMember> {
  const current = await getMemberById(id);
  if (!current || current.deleted_at) {
    throw new Error(`member ${id} not found`);
  }
  const topic =
    patch.topic !== undefined
      ? patch.topic.trim() || "untitled"
      : current.topic;
  const colour = patch.colour !== undefined ? patch.colour : current.colour;
  const note = patch.note !== undefined ? patch.note : current.note;
  const offset =
    patch.offset_min !== undefined
      ? Math.max(0, patch.offset_min)
      : current.offset_min;
  const duration =
    patch.duration_min !== undefined
      ? Math.max(0, patch.duration_min)
      : current.duration_min;
  const now = new Date().toISOString();
  const db = getDb();
  await db.execute(
    `UPDATE group_template_members
     SET topic = $1, colour = $2, note = $3, offset_min = $4, duration_min = $5, updated_at = $6
     WHERE id = $7 AND deleted_at IS NULL`,
    [topic, colour, note, offset, duration, now, id],
  );
  if (patch.category_ids !== undefined) {
    await setMemberCategories(id, patch.category_ids, now);
  }
  await touchGroup(current.group_id, now);
  const row = await getMemberById(id);
  if (!row) throw new Error(`member ${id} missing after update`);
  return row;
}

export async function softDeleteMember(id: number): Promise<void> {
  const current = await getMemberById(id);
  if (!current || current.deleted_at) return;
  const db = getDb();
  const now = new Date().toISOString();
  await db.execute(
    `UPDATE group_template_members SET deleted_at = $1, updated_at = $1
     WHERE id = $2 AND deleted_at IS NULL`,
    [now, id],
  );
  await touchGroup(current.group_id, now);
}

async function touchGroup(groupId: number, now: string): Promise<void> {
  const db = getDb();
  await db.execute(
    `UPDATE group_templates SET updated_at = $1 WHERE id = $2 AND deleted_at IS NULL`,
    [now, groupId],
  );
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
