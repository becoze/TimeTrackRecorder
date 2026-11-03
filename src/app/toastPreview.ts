// Dev only (V3.2 T50 CHK-1): Ctrl+Shift+T posts one toast of each kind, so the stack's look can be
// judged in place, and the capture scene `toast-kinds` can show it. main.ts loads it only in dev,
// so it never ships. The messages are samples; real ones come from Home and Settings.
import { useToasts } from "../composables/useToasts";

export function installToastPreview(): void {
  const { show } = useToasts();
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey && e.shiftKey && e.code === "KeyT")) return;
    e.preventDefault();
    show({ id: "preview-info", kind: "info", title: "Import cancelled" });
    show({
      id: "preview-success",
      kind: "success",
      title: "Merge import done",
      description: "Activities +12 / ~3 / skip 0; groups +1 / ~0 / skip 0; plans +0 / ~0 / skip 0",
    });
    show({
      id: "preview-error",
      kind: "error",
      title: "Couldn't load your timeline",
      description: "Nothing was changed or lost. Activities: database is locked",
    });
  });
}
