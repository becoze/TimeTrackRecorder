import { getDbPath } from "../lib/db/client";

/** Facts about the open database for the UI (the file path is fixed once boot has opened it). */
export function useDatabase() {
  return { path: getDbPath() };
}
