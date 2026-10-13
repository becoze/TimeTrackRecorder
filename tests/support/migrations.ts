/**
 * The app's schema for tests: the same `src-tauri/migrations/*.sql` files the Rust side embeds,
 * applied in version order (as sqlx does on load).
 */
import { readdirSync, readFileSync } from "node:fs";
import { execSqlite } from "./sqlPlugin";

export const MIGRATIONS_DIR = "src-tauri/migrations";

export interface MigrationFile {
  version: number;
  file: string;
  sql: string;
}

export function migrationFiles(): MigrationFile[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((file) => ({
      version: Number(file.slice(0, 4)),
      file,
      sql: readFileSync(`${MIGRATIONS_DIR}/${file}`, "utf8"),
    }));
}

/** Apply every migration above `afterVersion` to the open in-memory database. */
export function applyMigrations(afterVersion = 0): void {
  for (const m of migrationFiles()) {
    if (m.version > afterVersion) execSqlite(m.sql);
  }
}
