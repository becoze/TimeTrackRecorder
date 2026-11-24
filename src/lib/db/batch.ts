import { invoke } from "@tauri-apps/api/core";
import { DB_URL, getDb, tracked } from "./client";

/** One SQL write; `args` bind to `$1…$n` (as with `getDb().execute`). */
export interface Statement {
  sql: string;
  args: unknown[];
}

/**
 * A row by id, or by uuid while its id isn't known yet (a row written earlier
 * in the same batch). Numbers are ids, strings are uuids.
 */
export type RowRef = number | string;

/** SQL for the id of `ref` in `table`, bound to `param`. */
export function idOf(table: string, ref: RowRef, param: string): string {
  return typeof ref === "number"
    ? param
    : `(SELECT id FROM ${table} WHERE uuid = ${param})`;
}

/**
 * Runs the statements in one transaction (Rust `db_batch`): all apply, or none.
 * The plugin's own `execute` can't do this: each call may use another pooled connection.
 */
export async function runBatch(statements: Statement[]): Promise<void> {
  if (statements.length === 0) return;
  await tracked(invoke("db_batch", { db: DB_URL, statements }));
}

/**
 * A flat list's new order (V3.4 T55): each live row in `ids` gets its index + 1 as `sort_order`
 * and the stamp, in one statement.
 */
export function sortOrderStatement(table: "templates" | "group_templates", ids: number[], stamp: string): Statement {
  return {
    sql: `UPDATE ${table} SET updated_at = $2,
       sort_order = (SELECT key + 1 FROM json_each($1) WHERE value = ${table}.id)
     WHERE id IN (SELECT value FROM json_each($1)) AND deleted_at IS NULL`,
    args: [JSON.stringify(ids), stamp],
  };
}

/**
 * `UPDATE` of the live row `id` that sets only the patched `columns` (undefined = untouched,
 * null = NULL) and stamps `updated_at`. `columns` is the allow-list of patchable names.
 */
export function patchStatement(
  table: string,
  columns: readonly string[],
  id: number,
  patch: Record<string, unknown>,
  stamp: string,
): Statement {
  const keys = columns.filter((c) => patch[c] !== undefined);
  const set = [...keys, "updated_at"].map((k, i) => `${k} = $${i + 1}`);
  return {
    sql: `UPDATE ${table} SET ${set.join(", ")}
     WHERE id = $${keys.length + 2} AND deleted_at IS NULL`,
    args: [...keys.map((k) => patch[k]), stamp, id],
  };
}

/**
 * Runs `update` and returns the live row as `cols`: one call (`UPDATE … RETURNING`), or, when
 * `more` statements must commit with it, one batch plus one read. Throws
 * "`kind` `id` not found" when the row is missing or deleted.
 */
export async function updateReturning<R>(
  kind: string,
  table: string,
  cols: string,
  id: number,
  update: Statement,
  more: Statement[],
): Promise<R> {
  const db = getDb();
  let rows: R[];
  if (more.length === 0) {
    rows = await db.select<R[]>(`${update.sql} RETURNING ${cols}`, update.args);
  } else {
    await runBatch([update, ...more]);
    rows = await db.select<R[]>(
      `SELECT ${cols} FROM ${table} WHERE id = $1 AND deleted_at IS NULL`,
      [id],
    );
  }
  if (rows.length === 0) throw new Error(`${kind} ${id} not found`);
  return rows[0];
}

/** `INSERT … RETURNING cols`: the new row in the same call. */
export async function insertReturning<R>(insert: Statement, cols: string): Promise<R> {
  const [row] = await getDb().select<R[]>(`${insert.sql} RETURNING ${cols}`, insert.args);
  return row;
}

/** `YYYYMMDD-HHMMSS` in local time. */
function localStamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** Copies the DB to `timetrack.backup-<stamp>.db` next to it (Rust `db_backup`); keeps the newest 5. */
export async function backupDb(now: Date = new Date()): Promise<string> {
  return invoke<string>("db_backup", { db: DB_URL, stamp: localStamp(now) });
}
