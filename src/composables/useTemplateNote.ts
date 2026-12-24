import { computed, onScopeDispose, shallowReactive, watch, type Ref } from "vue";
import type { Template } from "../lib/models/types";
import { errorText } from "./listStore";
import { useTemplates } from "./useTemplates";
import { useToasts } from "./useToasts";

type Draft = { id: number; text: string };

export function useTemplateNote(open: Readonly<Ref<Template | null>>) {
  const { templates, update } = useTemplates();
  const drafts = shallowReactive(new Map<number, Draft>());
  let pending: Draft | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let saving = Promise.resolve();

  // Compare after the previous save lands: a quick undo may now need a write.
  async function save(draft: Draft) {
    const { id, text } = draft;
    const row = templates.value.find((t) => t.id === id);
    const note = text.trim() ? text : null;
    try {
      if (row && row.note !== note) await update(id, { note });
    } catch (e) {
      useToasts().show({ kind: "error", title: "Template note not saved", description: errorText(e) });
    } finally {
      if (drafts.get(id) === draft) drafts.delete(id);
    }
  }

  function takePending() {
    clearTimeout(timer);
    const draft = pending;
    pending = undefined;
    return draft;
  }

  function flush() {
    const draft = takePending();
    if (draft) saving = saving.then(() => save(draft));
    return saving;
  }

  function discard() {
    const draft = takePending();
    if (draft) drafts.delete(draft.id);
    return saving;
  }

  // The editor compares each change to its model, including a return to the saved text.
  const note = computed({
    get() {
      const row = open.value;
      return row ? drafts.get(row.id)?.text ?? row.note ?? "" : "";
    },
    set(text: string) {
      const id = open.value?.id;
      if (id == null) return;
      pending = { id, text };
      drafts.set(id, pending);
      clearTimeout(timer);
      timer = setTimeout(flush, 200);
    },
  });
  watch(() => open.value?.id, flush, { flush: "sync" });
  onScopeDispose(flush);
  return { note, flush, discard };
}
