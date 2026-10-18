import { getDb } from "./client";
import { runBatch } from "./batch";

/** Read a single app_settings value (or null if missing). */
export async function getSetting(key: string): Promise<string | null> {
  const db = getDb();
  const rows = await db.select<{ value: string }[]>(
    `SELECT value FROM app_settings WHERE key = $1`,
    [key],
  );
  return rows[0]?.value ?? null;
}

/** Upsert app_settings key/value. */
export async function setSetting(key: string, value: string): Promise<void> {
  await runBatch([
    {
      sql: `INSERT INTO app_settings (key, value) VALUES ($1, $2)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      args: [key, value],
    },
  ]);
}
