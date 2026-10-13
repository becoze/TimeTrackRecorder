import { invoke } from "@tauri-apps/api/core";
import { DB_URL } from "./client";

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
  await invoke("db_batch", { db: DB_URL, statements });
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
