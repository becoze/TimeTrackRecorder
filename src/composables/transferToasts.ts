// Settings' export and import results as toasts (V3.2 T50 Q7): pure, so the messages are tested.
// One id, so each new result replaces the last one.
import { errorText } from "./listStore";
import type { ToastInput } from "./useToasts";
import type { ExportResult, ImportResult } from "../lib/sync/fileDialogs";

export const TRANSFER_TOAST = "transfer";

/**
 * A store re-read after an import, and its error if the read failed. Activities and plans are left
 * out: Home's own load toast reports them (T50 CHK-3).
 */
export type Reload = { part: string; error: string | null };

export function exportToast(result: ExportResult | null): ToastInput {
  if (!result) return { id: TRANSFER_TOAST, kind: "info", title: "Export cancelled" };
  if (result.limitedMembers > 0) {
    return {
      id: TRANSFER_TOAST,
      kind: "info",
      title: "Exported with the seven-day group limit",
      description: `${result.limitedMembers} adjusted in the file only. Saved to ${result.path}`,
    };
  }
  return {
    id: TRANSFER_TOAST,
    kind: "success",
    title: "Export done",
    description: `${result.activityCount} activities, ${result.groupCount} groups to ${result.path}`,
  };
}

export function importToast(result: ImportResult | null, reloads: Reload[]): ToastInput {
  if (!result) return { id: TRANSFER_TOAST, kind: "info", title: "Import cancelled" };
  const label = result.mode === "replace" ? "Replace" : "Merge";
  const failed = reloads.filter((r) => r.error).map((r) => `${r.part}: ${r.error}`);
  if (failed.length) {
    return {
      id: TRANSFER_TOAST,
      kind: "error",
      title: `${label} import written, but reloading failed`,
      description: failed.join(" · "),
    };
  }
  const s = result.stats;
  return {
    id: TRANSFER_TOAST,
    kind: "success",
    title: `${label} import done`,
    description:
      `Activities +${s.activitiesInserted} / ~${s.activitiesUpdated} / skip ${s.activitiesSkipped}; ` +
      `groups +${s.groupsInserted} / ~${s.groupsUpdated} / skip ${s.groupsSkipped}; ` +
      `plans +${s.plansInserted} / ~${s.plansUpdated} / skip ${s.plansSkipped}`,
  };
}

export function transferFailedToast(what: "Export" | "Import", e: unknown): ToastInput {
  return { id: TRANSFER_TOAST, kind: "error", title: `${what} failed`, description: errorText(e) };
}
