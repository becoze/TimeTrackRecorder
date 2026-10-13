import { initDb } from "../../src/lib/db/client";
import { resetSqlite } from "./sqlPlugin";
import { resetInvoke } from "./tauriCore";
import { applyMigrations } from "./migrations";

/** Empty database with the app's schema: the same Rust migration files, applied in order. */
export async function freshDb(): Promise<void> {
  await resetSqlite();
  resetInvoke();
  applyMigrations();
  await initDb(); // cached after the first call; points at the new database
}
