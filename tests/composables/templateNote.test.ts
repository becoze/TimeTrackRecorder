import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { computed, effectScope, ref } from "vue";
import { useTemplateNote } from "../../src/composables/useTemplateNote";
import { useTemplates } from "../../src/composables/useTemplates";
import { useToasts } from "../../src/composables/useToasts";
import { listLiveTemplates } from "../../src/lib/db/templates";
import { freshDb } from "../support/db";
import { ipcLog } from "../support/ipcLog";
import { failNextSelect, holdNextSelect } from "../support/sqlPlugin";

const store = useTemplates();

beforeEach(async () => {
  await freshDb();
  await store.refresh();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

async function editor() {
  const first = await store.create();
  await store.update(first.id, { note: "Original" });
  const id = ref<number | null>(first.id);
  const open = computed(() => store.templates.value.find((t) => t.id === id.value) ?? null);
  const scope = effectScope();
  const editor = scope.run(() => useTemplateNote(open))!;
  ipcLog.length = 0;
  return { ...editor, id, scope };
}

test("the editor sees each keystroke, so a quick revert leaves the original untouched", async () => {
  const { note, scope } = await editor();
  note.value = "Original!";
  expect(note.value).toBe("Original!");
  note.value = "Original";
  await vi.advanceTimersByTimeAsync(200);
  expect(ipcLog).toEqual([]);
  expect((await listLiveTemplates())[0].note).toBe("Original");
  scope.stop();
});

test("typing restarts the 200 ms delay and clearing a note saves null", async () => {
  const { note, scope } = await editor();
  note.value = "Partial";
  await vi.advanceTimersByTimeAsync(150);
  note.value = "  ";
  await vi.advanceTimersByTimeAsync(199);
  expect(ipcLog).toEqual([]);
  await vi.advanceTimersByTimeAsync(1);
  expect((await listLiveTemplates())[0].note).toBeNull();
  scope.stop();
});

test("switching templates and leaving the page save each draft once under its own row", async () => {
  const { note, id, scope } = await editor();
  const second = await store.create();
  ipcLog.length = 0;
  note.value = "First";
  id.value = second.id;
  expect(note.value).toBe("");
  note.value = "Second";
  scope.stop();
  await vi.advanceTimersByTimeAsync(0);
  expect(ipcLog).toEqual(["sql.select", "sql.select"]);
  expect((await listLiveTemplates()).map((t) => t.note)).toEqual(["First", "Second"]);
  ipcLog.length = 0;
  await vi.advanceTimersByTimeAsync(200);
  expect(ipcLog).toEqual([]);
});

test("reopening during a slow save shows the draft and a subsequent revert wins", async () => {
  const { note, id, flush, scope } = await editor();
  const firstId = id.value;
  const second = await store.create();
  const release = holdNextSelect();
  note.value = "Temporary";
  await vi.advanceTimersByTimeAsync(200);
  id.value = second.id;
  note.value = "Second";
  id.value = firstId;
  expect(note.value).toBe("Temporary");
  note.value = "Original";
  const leaving = flush();
  release();
  await leaving;
  expect(note.value).toBe("Original");
  expect((await listLiveTemplates()).map((t) => t.note)).toEqual(["Original", "Second"]);
  scope.stop();
});

test("confirmed deletion cancels the pending edit before the panel closes", async () => {
  const { note, id, discard, scope } = await editor();
  note.value = "Pending";
  await discard();
  id.value = null;
  expect(note.value).toBe("");
  note.value = "Late input";
  scope.stop();
  await vi.advanceTimersByTimeAsync(200);
  expect(ipcLog).toEqual([]);
});

test("a failed save reports the error and the next edit can still save", async () => {
  const { note, flush, scope } = await editor();
  const { toasts, dismiss } = useToasts();
  note.value = "First try";
  failNextSelect("disk full");
  await flush();
  expect(toasts.value[0]).toMatchObject({ kind: "error", description: "disk full" });
  dismiss(toasts.value[0].id);
  expect(note.value).toBe("Original");
  note.value = "Retry";
  await flush();
  expect((await listLiveTemplates())[0].note).toBe("Retry");
  scope.stop();
});
