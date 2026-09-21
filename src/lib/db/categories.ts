import { getDb } from "./client";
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
  parent_id: number | null;
  sort_order?: number | null;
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

export async function insertCategory(
  input: UpsertCategoryInput,
): Promise<void> {
  const db = getDb();
  const sort =
    input.sort_order ?? (await nextSortOrder(input.parent_id));
  await db.execute(
    `INSERT INTO categories (uuid, name, colour, parent_id, sort_order, updated_at, deleted_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      input.uuid,
      input.name,
      input.colour,
      input.parent_id,
      sort,
      input.updated_at,
      input.deleted_at,
    ],
  );
}

export async function replaceCategoryByUuid(
  input: UpsertCategoryInput,
): Promise<void> {
  const db = getDb();
  await db.execute(
    `UPDATE categories
     SET name = $1, colour = $2, parent_id = $3,
         updated_at = $4, deleted_at = $5
     WHERE uuid = $6`,
    [
      input.name,
      input.colour,
      input.parent_id,
      input.updated_at,
      input.deleted_at,
      input.uuid,
    ],
  );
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
  await insertCategory({
    uuid,
    name,
    colour,
    parent_id: parentId,
    updated_at: now,
    deleted_at: null,
  });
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

export async function setCategoryParentId(
  id: number,
  parentId: number | null,
  sortOrder?: number,
): Promise<void> {
  if (parentId === id) return;
  const live = await listLiveCategories();
  if (parentId != null && !canAttachAsChild(live, id, parentId)) {
    throw new Error("Categories nest at most grandchild depth");
  }
  const sort = sortOrder ?? (await nextSortOrder(parentId));
  const now = new Date().toISOString();
  const db = getDb();
  await db.execute(
    `UPDATE categories
     SET parent_id = $1, sort_order = $2, updated_at = $3
     WHERE id = $4`,
    [parentId, sort, now, id],
  );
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
  const db = getDb();
  for (const cid of ids) {
    await db.execute(
      `UPDATE categories
       SET deleted_at = $1, updated_at = $1
       WHERE id = $2 AND deleted_at IS NULL`,
      [now, cid],
    );
    await db.execute(
      `DELETE FROM activity_object_categories WHERE category_id = $1`,
      [cid],
    );
    await db.execute(
      `UPDATE activity_objects
       SET category_id = NULL, updated_at = $1
       WHERE category_id = $2 AND deleted_at IS NULL`,
      [now, cid],
    );
    await db.execute(
      `DELETE FROM template_categories WHERE category_id = $1`,
      [cid],
    );
    await db.execute(
      `DELETE FROM group_template_member_categories WHERE category_id = $1`,
      [cid],
    );
    await db.execute(
      `UPDATE templates
       SET category_id = (
         SELECT tc.category_id FROM template_categories tc
         WHERE tc.template_id = templates.id
         ORDER BY tc.sort_order ASC, tc.category_id ASC
         LIMIT 1
       ), updated_at = $1
       WHERE deleted_at IS NULL AND category_id = $2`,
      [now, cid],
    );
  }
}

export async function wipeCategories(): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM activity_object_categories`);
  await db.execute(`DELETE FROM template_categories`);
  await db.execute(`DELETE FROM group_template_member_categories`);
  await db.execute(`DELETE FROM categories`);
}
