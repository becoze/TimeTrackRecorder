import { getDb } from "./client";
import type { Template } from "../models/types";

/** All template rows including tombstones (for export / merge). */
export async function listAllTemplates(): Promise<Template[]> {
  const db = getDb();
  return db.select<Template[]>(
    `SELECT id, uuid, name, category_id, colour, topic, note, updated_at, deleted_at
     FROM templates
     ORDER BY id ASC`,
  );
}

export async function getTemplateByUuid(
  uuid: string,
): Promise<Template | null> {
  const db = getDb();
  const rows = await db.select<Template[]>(
    `SELECT id, uuid, name, category_id, colour, topic, note, updated_at, deleted_at
     FROM templates WHERE uuid = $1`,
    [uuid],
  );
  return rows[0] ?? null;
}

export interface UpsertTemplateInput {
  uuid: string;
  name: string;
  colour: string | null;
  topic: string | null;
  note: string | null;
  updated_at: string;
  deleted_at: string | null;
}

export async function insertTemplate(
  input: UpsertTemplateInput,
): Promise<void> {
  const db = getDb();
  await db.execute(
    `INSERT INTO templates
      (uuid, name, category_id, colour, topic, note, updated_at, deleted_at)
     VALUES ($1, $2, NULL, $3, $4, $5, $6, $7)`,
    [
      input.uuid,
      input.name,
      input.colour,
      input.topic,
      input.note,
      input.updated_at,
      input.deleted_at,
    ],
  );
}

export async function replaceTemplateByUuid(
  input: UpsertTemplateInput,
): Promise<void> {
  const db = getDb();
  await db.execute(
    `UPDATE templates
     SET name = $1, colour = $2, topic = $3, note = $4,
         updated_at = $5, deleted_at = $6, category_id = NULL
     WHERE uuid = $7`,
    [
      input.name,
      input.colour,
      input.topic,
      input.note,
      input.updated_at,
      input.deleted_at,
      input.uuid,
    ],
  );
}

export async function wipeTemplates(): Promise<void> {
  const db = getDb();
  await db.execute(`DELETE FROM templates`);
}
