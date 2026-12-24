import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pendingFieldSave } from "../../src/composables/pendingFieldSave";

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("new typing restarts only that field's 200 ms delay", () => {
  const writes: string[] = [];
  const topic = pendingFieldSave(async () => { writes.push("topic"); });
  const note = pendingFieldSave(async () => { writes.push("note"); });
  topic.schedule();
  note.schedule();
  vi.advanceTimersByTime(150);
  topic.schedule();
  vi.advanceTimersByTime(50);
  expect(writes).toEqual(["note"]);
  vi.advanceTimersByTime(149);
  expect(writes).toEqual(["note"]);
  vi.advanceTimersByTime(1);
  expect(writes).toEqual(["note", "topic"]);
  expect(note.flush()).toBeUndefined();
});

test("leaving saves the current value once and returns the write that Undo must wait for", () => {
  const write = Promise.resolve();
  const save = vi.fn(() => write);
  const typed = vi.fn(() => write);
  const field = pendingFieldSave(save);
  field.schedule(typed);
  expect(field.flush()).toBe(write);
  expect(field.flush()).toBeUndefined();
  vi.runAllTimers();
  expect(save).toHaveBeenCalledTimes(1);
  expect(typed).not.toHaveBeenCalled();
});

test("the delayed Group note keeps its typed value and cancellation discards the next write", () => {
  const save = vi.fn(async () => {});
  const typed = vi.fn(async () => {});
  const field = pendingFieldSave(save);
  field.schedule(typed);
  vi.advanceTimersByTime(200);
  field.schedule();
  field.cancel();
  vi.runAllTimers();
  expect(typed).toHaveBeenCalledTimes(1);
  expect(save).not.toHaveBeenCalled();
  expect(field.flush()).toBeUndefined();
});
