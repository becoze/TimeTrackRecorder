import { getDb } from "./client";
import {
  idOf,
  insertReturning,
  patchStatement,
  runBatch,
  updateReturning,
  type RowRef,
  type Statement,
} from "./batch";
import type { Category } from "../models/types";
import { COLOUR_CYCLE } from "../timeline/colourCycle";
import {
  canAttachAsChild,
  descendantIds,
} from "../categories/nest";

// A branch can survive a deletion on another device. Its first live row is a root
// for display, edits and sibling order, without a write to the surviving row.
const LIVE_PARENT = `(SELECT p.id FROM categories p
    WHERE p.id = categories.parent_id AND p.deleted_at IS NULL)`;

function categoryColumns(parent: string): string {
  return `id, uuid, name, colour, ${parent} AS parent_id, sort_order, updated_at, deleted_at`;
}

const LIVE_COLS = categoryColumns(LIVE_PARENT);

const DEFAULT_CATEGORY_COLOUR = COLOUR_CYCLE[0];

export async function listAllCategories(): Promise<Category[]> {
  const db = getDb();
  return db.select<Category[]>(
    `SELECT ${categoryColumns("parent_id")}
     FROM categories
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
}

export async function listLiveCategories(): Promise<Category[]> {
  const db = getDb();
  return db.select<Category[]>(
    `SELECT ${LIVE_COLS}
     FROM categories
     WHERE deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
}

export interface UpsertCategoryInput {
  uuid: string;
  name: string;
  colour: string | null;
  /** Parent id, or uuid of a parent written earlier in the same batch; null = root. */
  parent: RowRef | null;
  sort_order: number;
  updated_at: string;
  deleted_at: string | null;
}

async function nextSortOrder(parentId: number | null): Promise<number> {
  const db = getDb();
  const rows = await db.select<{ m: number | null }[]>(
    `SELECT MAX(sort_order) as m FROM categories
     WHERE deleted_at IS NULL AND ${LIVE_PARENT} IS $1`,
    [parentId],
  );
  return (rows[0]?.m ?? 0) + 1;
}

/** The parent reference ($4: a row id, or a uuid written earlier in the batch) and the shared arguments. */
function categoryParts(input: UpsertCategoryInput): { parent: string; args: unknown[] } {
  return {
    parent: input.parent == null ? "NULL" : idOf("categories", input.parent, "$4"),
    args: [
      input.uuid,
      input.name,
      input.colour,
      input.parent,
      input.sort_order,
      input.updated_at,
      input.deleted_at,
    ],
  };
}

/** Insert a category, parent and position included; keyed by uuid. */
export function insertCategoryStatement(input: UpsertCategoryInput): Statement {
  const { parent, args } = categoryParts(input);
  return {
    sql: `INSERT INTO categories (uuid, name, colour, parent_id, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, ${parent}, $5, $6, $7)`,
    args,
  };
}

/** Replace the category with this uuid, parent and position included. */
export function replaceCategoryStatement(input: UpsertCategoryInput): Statement {
  const { parent, args } = categoryParts(input);
  return {
    sql: `UPDATE categories
     SET name = $2, colour = $3, parent_id = ${parent}, sort_order = $5,
         updated_at = $6, deleted_at = $7
     WHERE uuid = $1`,
    args,
  };
}

export async function createCategory(input: {
  name: string;
  colour?: string | null;
  parent_id?: number | null;
}): Promise<Category> {
  const parentId = input.parent_id ?? null;
  if (parentId != null) {
    const live = await listLiveCategories();
    const fakeId = -1;
    const probe: Category = {
      id: fakeId,
      uuid: "",
      name: "",
      colour: null,
      parent_id: parentId,
      sort_order: 0,
      updated_at: "",
      deleted_at: null,
    };
    const cats = [...live, probe];
    if (!canAttachAsChild(cats, fakeId, parentId)) {
      throw new Error("Categories nest at most grandchild depth");
    }
  }
  const now = new Date().toISOString();
  const uuid = crypto.randomUUID();
  const name = input.name.trim() || "untitled";
  const colour = input.colour ?? DEFAULT_CATEGORY_COLOUR;
  return insertReturning<Category>(
    insertCategoryStatement({
      uuid,
      name,
      colour,
      parent: parentId,
      sort_order: await nextSortOrder(parentId),
      updated_at: now,
      deleted_at: null,
    }),
    LIVE_COLS,
  );
}

export async function updateCategory(
  id: number,
  patch: { name?: string; colour?: string | null },
): Promise<Category> {
  const now = new Date().toISOString();
  const name =
    patch.name === undefined ? undefined : patch.name.trim() || "untitled";
  return updateReturning<Category>(
    "category",
    "categories",
    LIVE_COLS,
    id,
    patchStatement("categories", ["name", "colour"], id, { ...patch, name }, now),
    [],
  );
}

/** Move a category under `parentId`, before `beforeId` (null = last); returns the parent's new child order and the stamp. */
export async function moveCategory(
  id: number,
  parentId: number | null,
  beforeId: number | null,
): Promise<{ order: number[]; stamp: string }> {
  const live = await listLiveCategories();
  if (parentId != null && !canAttachAsChild(live, id, parentId)) {
    throw new Error("Illegal category drop");
  }
  const siblings = live
    .filter((c) => c.id !== id && (c.parent_id ?? null) === parentId)
    .sort((a, b) => (a.sort_order ?? a.id) - (b.sort_order ?? b.id));
  const ids = siblings.map((c) => c.id);
  const at = beforeId != null ? ids.indexOf(beforeId) : -1;
  if (at >= 0) ids.splice(at, 0, id);
  else ids.push(id);
  const stamp = new Date().toISOString();
  // One statement: each sibling's position is its index in the new order.
  await runBatch([
    {
      sql: `UPDATE categories
       SET parent_id = $1, updated_at = $3,
           sort_order = (SELECT key + 1 FROM json_each($2) WHERE value = categories.id)
       WHERE id IN (SELECT value FROM json_each($2))`,
      args: [parentId, JSON.stringify(ids), stamp],
    },
  ]);
  return { order: ids, stamp };
}

/**
 * Tombstones the category and its descendants. Returns the stamp written and the live groups
 * it stamped because a member lost a tag (null if the category was not live).
 */
export async function softDeleteCategoryTree(
  id: number,
): Promise<{ stamp: string; groupIds: number[] } | null> {
  const db = getDb();
  const [live, memberTags] = await Promise.all([
    listLiveCategories(),
    db.select<{ group_id: number; category_id: number }[]>(
      `SELECT DISTINCT m.group_id, c.category_id
       FROM group_template_member_categories c
       INNER JOIN group_template_members m ON m.id = c.member_id
       INNER JOIN group_templates g ON g.id = m.group_id
       WHERE m.deleted_at IS NULL AND g.deleted_at IS NULL`,
    ),
  ]);
  const target = live.find((c) => c.id === id);
  if (!target) return null;
  const tree = [id, ...descendantIds(live, id)];
  const groupIds = [
    ...new Set(memberTags.filter((t) => tree.includes(t.category_id)).map((t) => t.group_id)),
  ];
  const ids = JSON.stringify(tree);
  const now = new Date().toISOString();
  const inTree = `IN (SELECT value FROM json_each($2))`;
  // One transaction for the whole tree; each statement covers every category in it.
  await runBatch([
    {
      sql: `UPDATE categories SET deleted_at = $1, updated_at = $1
       WHERE id ${inTree} AND deleted_at IS NULL`,
      args: [now, ids],
    },
    // Every row that loses a tag is a change (last-write-wins sync).
    {
      sql: `UPDATE activity_objects SET updated_at = $1
       WHERE deleted_at IS NULL AND id IN (
         SELECT activity_id FROM activity_object_categories WHERE category_id ${inTree}
       )`,
      args: [now, ids],
    },
    {
      sql: `DELETE FROM activity_object_categories WHERE category_id ${inTree}`,
      args: [now, ids],
    },
    {
      sql: `UPDATE templates SET updated_at = $1
       WHERE deleted_at IS NULL AND id IN (
         SELECT template_id FROM template_categories WHERE category_id ${inTree}
       )`,
      args: [now, ids],
    },
    {
      sql: `DELETE FROM template_categories WHERE category_id ${inTree}`,
      args: [now, ids],
    },
    // Members carry no export stamp of their own; their group's stamp decides merges (QA-N4).
    {
      sql: `UPDATE group_templates SET updated_at = $1
       WHERE deleted_at IS NULL AND id IN (
         SELECT group_id FROM group_template_members WHERE deleted_at IS NULL AND id IN (
           SELECT member_id FROM group_template_member_categories WHERE category_id ${inTree}
         )
       )`,
      args: [now, ids],
    },
    {
      sql: `UPDATE group_template_members SET updated_at = $1
       WHERE deleted_at IS NULL AND id IN (
         SELECT member_id FROM group_template_member_categories WHERE category_id ${inTree}
       )`,
      args: [now, ids],
    },
    {
      sql: `DELETE FROM group_template_member_categories WHERE category_id ${inTree}`,
      args: [now, ids],
    },
  ]);
  return { stamp: now, groupIds };
}

/** Replace import: delete all categories and every tag link. */
export const WIPE_CATEGORIES: Statement[] = [
  { sql: `DELETE FROM activity_object_categories`, args: [] },
  { sql: `DELETE FROM template_categories`, args: [] },
  { sql: `DELETE FROM group_template_member_categories`, args: [] },
  { sql: `DELETE FROM categories`, args: [] },
];
