import { initDb } from "../../src/lib/db/client";
import { runMigrations } from "../../src/lib/db/migrations";
import { resetSqlite } from "./sqlPlugin";
import { resetInvoke } from "./tauriCore";

/**
 * Empty database with today's schema, built by the app's own migration runner.
 * Note: the real app also runs the Rust migrations first (until T35 makes them the only source).
 */
export async function freshDb(): Promise<void> {
  await resetSqlite();
  resetInvoke();
  const db = await initDb(); // cached after the first call; points at the new database
  await runMigrations(db);
}
