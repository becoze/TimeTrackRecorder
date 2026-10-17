/**
 * Every JS → Rust call the test doubles serve, in order (V3.3 T36): plugin calls as
 * `sql.select` / `sql.execute`, app commands by name (`db_batch`, `db_backup`).
 * In the app each entry is one IPC round trip.
 */
export const ipcLog: string[] = [];

/** App commands only (no plugin SQL calls). */
export function commandLog(): string[] {
  return ipcLog.filter((c) => !c.startsWith("sql."));
}

/** The calls `action` makes, plugin calls without their `sql.` prefix. */
export async function callsOf(action: () => Promise<unknown>): Promise<string[]> {
  ipcLog.length = 0;
  await action();
  return ipcLog.map((c) => c.replace(/^sql\./, ""));
}
