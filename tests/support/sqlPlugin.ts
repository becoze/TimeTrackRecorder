/**
 * Test double for `@tauri-apps/plugin-sql`: the same `load` / `select` / `execute` shape,
 * running real SQL on in-memory SQLite (sql.js).
 *
 * Args are bound by name (`$1`, `$2`, …). sql.js binds an array by order of first
 * appearance, so `SET b = $2 WHERE a = $1` would silently swap values; named binding
 * matches how the plugin (sqlx) numbers them.
 */
import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from "sql.js";
import { ipcLog } from "./ipcLog";

type SqlJs = Awaited<ReturnType<typeof initSqlJs>>;

let sqlJs: SqlJs | null = null;
let current: SqlJsDatabase | null = null;

async function engine(): Promise<SqlJs> {
  sqlJs ??= await initSqlJs();
  return sqlJs;
}

/** Replace the open database with an empty one (or one loaded from `bytes`). */
export async function resetSqlite(bytes?: Uint8Array): Promise<void> {
  const SQL = await engine();
  current?.close();
  current = new SQL.Database(bytes);
  current.exec("PRAGMA foreign_keys = ON");
}

/** Bytes of the open database (used to write the capture fixture file). */
export function exportSqlite(): Uint8Array {
  const db = open();
  const bytes = db.export();
  // sql.js reopens the connection during export, resetting connection-local options.
  db.exec("PRAGMA foreign_keys = ON");
  return bytes;
}

/** Run a whole SQL script (several statements), as sqlx runs one migration file. */
export function execSqlite(sql: string): void {
  open().exec(sql);
}

function open(): SqlJsDatabase {
  if (!current) throw new Error("sqlPlugin: call resetSqlite() before using the DB");
  return current;
}

function named(args: unknown[]): Record<string, SqlValue> {
  return Object.fromEntries(args.map((v, i) => [`$${i + 1}`, (v ?? null) as SqlValue]));
}

export interface BatchStatement {
  sql: string;
  args: unknown[];
}

/**
 * Same contract as the Rust `db_batch`: one transaction, all statements or none.
 * `failAt` (tests only) throws before statement `failAt`, after the earlier ones ran.
 */
export function batchSqlite(statements: BatchStatement[], failAt: number | null = null): void {
  const db = open();
  db.exec("BEGIN");
  try {
    statements.forEach((s, i) => {
      if (i === failAt) throw new Error(`injected failure at statement ${i}`);
      const stmt = db.prepare(s.sql);
      try {
        stmt.bind(named(s.args));
        while (stmt.step()) {
          /* drain */
        }
      } finally {
        stmt.free();
      }
    });
    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

let held: Promise<void> | null = null;

/** Tests only: the next `select` waits until the returned function is called (a slow IPC read). */
export function holdNextSelect(): () => void {
  let release = () => {};
  held = new Promise((resolve) => {
    release = resolve;
  });
  return release;
}

/** Tests only: the next `select` fails with `message` (a failed IPC read). */
export function failNextSelect(message: string): void {
  held = Promise.reject(new Error(message));
}

export default class Database {
  static async load(_url: string): Promise<Database> {
    if (!current) await resetSqlite();
    return new Database();
  }

  async select<T>(sql: string, args: unknown[] = []): Promise<T> {
    ipcLog.push("sql.select");
    if (held) {
      const wait = held;
      held = null;
      await wait;
    }
    const stmt = open().prepare(sql);
    try {
      stmt.bind(named(args));
      const rows: Record<string, SqlValue>[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject());
      return rows as T;
    } finally {
      stmt.free();
    }
  }

  async execute(sql: string, args: unknown[] = []): Promise<{ rowsAffected: number; lastInsertId: number }> {
    ipcLog.push("sql.execute");
    const db = open();
    const stmt = db.prepare(sql);
    try {
      stmt.bind(named(args));
      while (stmt.step()) {
        /* drain */
      }
    } finally {
      stmt.free();
    }
    const id = db.exec("SELECT last_insert_rowid()")[0]?.values[0]?.[0];
    return { rowsAffected: db.getRowsModified(), lastInsertId: Number(id ?? 0) };
  }
}
