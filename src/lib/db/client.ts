import Database from "@tauri-apps/plugin-sql";
import { appConfigDir, join } from "@tauri-apps/api/path";
import { runMigrations } from "./migrations";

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

/**
 * Open SQLite via tauri-plugin-sql.
 * File lands at {appConfigDir}/timetrack.db
 * (Windows: %AppData%\TimeTrackRecorder\timetrack.db — matches platform-notes.md).
 *
 * Schema is applied by Rust migrations on load/preload; frontend runner is
 * idempotent (IF NOT EXISTS) for safety and schema_migrations bookkeeping.
 */
export async function initDb(): Promise<Database> {
  if (dbInstance) {
    return dbInstance;
  }

  const configDir = await appConfigDir();
  dbPathCache = await join(configDir, "timetrack.db");

  dbInstance = await Database.load(DB_URL);
  await runMigrations(dbInstance);
  return dbInstance;
}
