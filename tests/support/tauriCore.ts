/**
 * Test double for `@tauri-apps/api/core`: `invoke` runs the app's own Rust commands
 * (`db_batch`, `db_backup` in src-tauri/src/db_batch.rs) on the in-memory SQLite,
 * with the same contract: a batch applies every statement or none.
 */
import { batchSqlite, type BatchStatement } from "./sqlPlugin";

const DB_URL = "sqlite:timetrack.db";

/** Commands invoked, in order (tests assert the backup comes before any write). */
export const invokeLog: string[] = [];

let failBatchAt: number | null = null;
let backupError: string | null = null;

/** The next `db_batch` throws at statement `index` (0-based), after running the ones before it. */
export function failNextBatchAt(index: number): void {
  failBatchAt = index;
}

/** The next `db_backup` throws `message`. */
export function failNextBackup(message: string): void {
  backupError = message;
}

export function resetInvoke(): void {
  invokeLog.length = 0;
  failBatchAt = null;
  backupError = null;
}

export async function invoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  invokeLog.push(cmd);
  if (args.db !== DB_URL) throw new Error(`database not loaded: ${String(args.db)}`);
  if (cmd === "db_batch") {
    const failAt = failBatchAt;
    failBatchAt = null;
    batchSqlite(args.statements as BatchStatement[], failAt);
    return undefined as T;
  }
  if (cmd === "db_backup") {
    const error = backupError;
    backupError = null;
    if (error) throw new Error(error);
    return `C:/test-app-config/timetrack.backup-${String(args.stamp)}.db` as T;
  }
  throw new Error(`invoke: no test double for ${cmd}`);
}
