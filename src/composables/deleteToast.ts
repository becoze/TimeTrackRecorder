// The toast after a delete (V3.4 T57 Q11): one id, so a second delete replaces the first; success,
// so it closes after 5s; the line names what went.
import { errorText } from "./listStore";
import { useToasts } from "./useToasts";

export const DELETE_TOAST = "delete";

export function showDeleted(what: string) {
  useToasts().show({ id: DELETE_TOAST, kind: "success", title: "Deleted", description: what });
}

/** A delete from the canvas that failed (V3.4 T70 Q13): no save-error line there, so an error toast. */
export function showDeleteFailed(e: unknown) {
  useToasts().show({ id: DELETE_TOAST, kind: "error", title: "Delete failed", description: errorText(e) });
}
