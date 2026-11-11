// The toast after a delete (V3.4 T57 Q11): one id, so a second delete replaces the first; success,
// so it closes after 5s; the line names what went.
import { useToasts } from "./useToasts";

export const DELETE_TOAST = "delete";

export function showDeleted(what: string) {
  useToasts().show({ id: DELETE_TOAST, kind: "success", title: "Deleted", description: what });
}
