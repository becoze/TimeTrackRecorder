import Database from "@tauri-apps/plugin-sql";
import { appConfigDir, join } from "@tauri-apps/api/path";

/** Relative to Tauri app_config_dir (plugin requirement). */
export const DB_URL = "sqlite:timetrack.db";

let dbInstance: Database | null = null;
let dbPathCache: string | null = null;

/** Absolute filesystem path to timetrack.db (for UI / debugging). */
export function getDbPath(): string | null {
  return dbPathCache;
}

export function getDb(): Database {
  if (!dbInstance) {
    throw new Error("Database not initialized. Call initDb() before mount.");
  }
  return dbInstance;
}

/** Database calls not yet settled (V3.4 T63 check CHK-2), and who waits for none. */
let inFlight = 0;
let idleWaiters: (() => void)[] = [];

/** Counts `call` as in flight until it settles. */
export function tracked<T>(call: Promise<T>): Promise<T> {
  inFlight++;
  return call.finally(() => {
    inFlight--;
    if (inFlight > 0) return;
    const waiting = idleWaiters;
    idleWaiters = [];
    for (const wake of waiting) wake();
  });
}

/**
 * Resolves once no database call is in flight and the code that awaited the last one has run (one
 * task later, so a store has mirrored and recorded it): an undo plays after every write before it.
 */
export async function whenIdle(): Promise<void> {
  for (;;) {
    if (inFlight > 0) await new Promise<void>((wake) => idleWaiters.push(wake));
    await new Promise((settle) => setTimeout(settle, 0));
    if (inFlight === 0) return;
  }
}

/** The plugin's database with each `select` and `execute` counted as in flight. */
function counted(db: Database): Database {
  return new Proxy(db, {
    get(target, key, receiver) {
      const value: unknown = Reflect.get(target, key, receiver);
      if ((key !== "select" && key !== "execute") || typeof value !== "function") return value;
      return (...args: unknown[]) => tracked(value.apply(target, args) as Promise<unknown>);
    },
  });
}

/**
 * Open SQLite via tauri-plugin-sql.
 * File lands at {appConfigDir}/timetrack.db
 * (Windows: %AppData%\TimeTrackRecorder\timetrack.db — matches platform-notes.md).
 *
 * The schema comes only from the Rust migrations (src-tauri/migrations), which the
 * plugin applies when the database is loaded.
 */
export async function initDb(): Promise<Database> {
  if (dbInstance) {
    return dbInstance;
  }

  const configDir = await appConfigDir();
  dbPathCache = await join(configDir, "timetrack.db");

  dbInstance = counted(await Database.load(DB_URL));
  return dbInstance;
}
