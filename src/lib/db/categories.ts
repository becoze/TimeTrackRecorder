import { getDb } from "./client";
import { idOf, runBatch, type RowRef, type Statement } from "./batch";
import type { Category } from "../models/types";
import { COLOUR_CYCLE } from "../timeline/colourCycle";
import {
  canAttachAsChild,
  descendantIds,
} from "../categories/nest";

const SELECT_COLS = `id, uuid, name, colour, parent_id, sort_order, updated_at, deleted_at`;

export const DEFAULT_CATEGORY_COLOUR = COLOUR_CYCLE[0];

export async function listAllCategories(): Promise<Category[]> {
  const db = getDb();
  return db.select<Category[]>(
    `SELECT ${SELECT_COLS}
     FROM categories
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
}

export async function listLiveCategories(): Promise<Category[]> {
  const db = getDb();
  return db.select<Category[]>(
    `SELECT ${SELECT_COLS}
     FROM categories
     WHERE deleted_at IS NULL
     ORDER BY COALESCE(sort_order, id) ASC, id ASC`,
  );
}

export async function getCategoryByUuid(
  uuid: string,
): Promise<Category | null> {
  const db = getDb();
  const rows = await db.select<Category[]>(
    `SELECT ${SELECT_COLS}
     FROM categories WHERE uuid = $1`,
    [uuid],
  );
  return rows[0] ?? null;
}

export async function getCategoryById(id: number): Promise<Category | null> {
  const db = getDb();
  const rows = await db.select<Category[]>(
    `SELECT ${SELECT_COLS}
     FROM categories WHERE id = $1`,
    [id],
  );
  return rows[0] ?? null;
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
     WHERE deleted_at IS NULL AND ifnull(parent_id, -1) = ifnull($1, -1)`,
    [parentId],
  );
  return (rows[0]?.m ?? 0) + 1;
}

/** Insert a category (or replace it when `exists`), parent and position included; keyed by uuid. */
export function categoryWriteStatement(
  input: UpsertCategoryInput,
  exists: boolean,
): Statement {
  const parent =
    input.parent == null ? "NULL" : idOf("categories", input.parent, "$4");
  const args = [
    input.uuid,
    input.name,
    input.colour,
    input.parent,
    input.sort_order,
    input.updated_at,
    input.deleted_at,
  ];
  return exists
    ? {
        sql: `UPDATE categories
     SET name = $2, colour = $3, parent_id = ${parent}, sort_order = $5,
         updated_at = $6, deleted_at = $7
     WHERE uuid = $1`,
        args,
      }
    : {
        sql: `INSERT INTO categories (uuid, name, colour, parent_id, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, ${parent}, $5, $6, $7)`,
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
  await runBatch([
    categoryWriteStatement(
      {
        uuid,
        name,
        colour,
        parent: parentId,
        sort_order: await nextSortOrder(parentId),
        updated_at: now,
        deleted_at: null,
      },
      false,
    ),
  ]);
  const row = await getCategoryByUuid(uuid);
  if (!row) throw new Error("createCategory: row missing after insert");
  return row;
}

export async function updateCategory(
  id: number,
  patch: { name?: string; colour?: string | null },
): Promise<Category> {
  const current = await getCategoryById(id);
  if (!current || current.deleted_at) {
    throw new Error(`category ${id} not found`);
  }
  const name =
    patch.name !== undefined ? patch.name.trim() || "untitled" : current.name;
  const colour =
    patch.colour !== undefined ? patch.colour : current.colour;
  const now = new Date().toISOString();
  const db = getDb();
  await db.execute(
    `UPDATE categories
     SET name = $1, colour = $2, updated_at = $3
     WHERE id = $4 AND deleted_at IS NULL`,
    [name, colour, now, id],
  );
  const row = await getCategoryById(id);
  if (!row) throw new Error(`category ${id} missing after update`);
  return row;
}

/** Reparent and/or reorder. `beforeId` = insert before that sibling (same new parent). */
export async function moveCategory(
  id: number,
  parentId: number | null,
  beforeId: number | null,
): Promise<void> {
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
  const now = new Date().toISOString();
  const db = getDb();
  for (let i = 0; i < ids.length; i++) {
    await db.execute(
      `UPDATE categories
       SET parent_id = $1, sort_order = $2, updated_at = $3
       WHERE id = $4`,
      [parentId, i + 1, now, ids[i]],
    );
  }
}

export async function softDeleteCategoryTree(id: number): Promise<void> {
  const live = await listLiveCategories();
  const target = live.find((c) => c.id === id);
  if (!target) return;
  const ids = [id, ...descendantIds(live, id)];
  const now = new Date().toISOString();
  // One transaction for the whole tree.
  await runBatch(
    ids.flatMap((cid) => [
      {
        sql: `UPDATE categories
       SET deleted_at = $1, updated_at = $1
       WHERE id = $2 AND deleted_at IS NULL`,
        args: [now, cid],
      },
      // Every row that loses the tag is a change (last-write-wins sync).
      {
        sql: `UPDATE activity_objects SET updated_at = $1
       WHERE deleted_at IS NULL AND id IN (
         SELECT activity_id FROM activity_object_categories WHERE category_id = $2
       )`,
        args: [now, cid],
      },
      {
        sql: `DELETE FROM activity_object_categories WHERE category_id = $1`,
        args: [cid],
      },
      {
        sql: `UPDATE templates SET updated_at = $1
       WHERE deleted_at IS NULL AND id IN (
         SELECT template_id FROM template_categories WHERE category_id = $2
       )`,
        args: [now, cid],
      },
      {
        sql: `DELETE FROM template_categories WHERE category_id = $1`,
        args: [cid],
      },
      {
        sql: `DELETE FROM group_template_member_categories WHERE category_id = $1`,
        args: [cid],
      },
    ]),
  );
}

/** Replace import: delete all categories and every tag link. */
export const WIPE_CATEGORIES: Statement[] = [
  { sql: `DELETE FROM activity_object_categories`, args: [] },
  { sql: `DELETE FROM template_categories`, args: [] },
  { sql: `DELETE FROM group_template_member_categories`, args: [] },
  { sql: `DELETE FROM categories`, args: [] },
];
