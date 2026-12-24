// The toast system (V3.2 T50): the store's stack, ids and timers; Home's load-error toast on a real
// failed read; Settings' export / import result messages.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { effectScope } from "vue";
import { freshDb } from "../support/db";
import { getDb } from "../../src/lib/db/client";
import { MAX_TOASTS, useToasts } from "../../src/composables/useToasts";
import { DELETE_TOAST, showDeleted } from "../../src/composables/deleteToast";
import { HOME_LOAD_TOAST, homeLoadDescription, useHomeLoadToast } from "../../src/composables/useHomeLoadToast";
import { exportToast, importToast, transferFailedToast, TRANSFER_TOAST } from "../../src/composables/transferToasts";
import { useActivities } from "../../src/composables/useActivities";
import { usePlans } from "../../src/composables/usePlans";
import type { ImportResult } from "../../src/lib/sync/fileDialogs";

const store = useToasts();
const ids = () => store.toasts.value.map((t) => t.id);

function clear() {
  store.setPointerOn(null);
  store.setFocusInside(false);
  for (const id of ids()) store.dismiss(id);
}

describe("the toast store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clear();
  });
  afterEach(() => {
    clear();
    vi.useRealTimers();
  });

  test("newest on top; the same id updates in place instead of stacking a copy", () => {
    store.show({ id: "a", kind: "error", title: "A" });
    store.show({ id: "b", kind: "error", title: "B" });
    expect(ids()).toEqual(["b", "a"]);
    store.show({ id: "a", kind: "error", title: "A again", description: "now with text" });
    expect(ids()).toEqual(["b", "a"]);
    expect(store.toasts.value[1]).toMatchObject({ id: "a", kind: "error", title: "A again", description: "now with text" });
  });

  test("a newer toast covers an older one; an update keeps its place in that order (U2)", () => {
    store.show({ id: "old", kind: "error", title: "Old" });
    store.show({ id: "new", kind: "error", title: "New" });
    const order = (id: string) => store.toasts.value.find((t) => t.id === id)?.order ?? 0;
    expect(order("new")).toBeGreaterThan(order("old"));
    const before = order("old");
    store.show({ id: "old", kind: "error", title: "Old, updated" });
    expect(order("old")).toBe(before);
    expect(order("new")).toBeGreaterThan(order("old"));
  });

  test("a toast without an id gets one of its own", () => {
    const one = store.show({ kind: "error", title: "One" });
    const two = store.show({ kind: "error", title: "Two" });
    expect(one).not.toBe(two);
    expect(ids()).toEqual([two, one]);
  });

  test(`at most ${MAX_TOASTS}: a further one pushes the oldest out`, () => {
    for (const id of ["1", "2", "3", "4"]) store.show({ id, kind: "error", title: id });
    expect(ids()).toEqual(["4", "3", "2"]);
  });

  test("a full stack pushes out its oldest non-error first, so an error stays (MF-70)", () => {
    store.show({ id: "err", kind: "error", title: "Err" });
    store.show({ id: "a", kind: "success", title: "A" });
    store.show({ id: "b", kind: "info", title: "B" });
    store.show({ id: "c", kind: "success", title: "C" });
    expect(ids()).toEqual(["c", "b", "err"]);
  });

  test("with every other toast an error, a new success is the one left out", () => {
    for (const id of ["e1", "e2", "e3"]) store.show({ id, kind: "error", title: id });
    store.show({ id: "s", kind: "success", title: "S" });
    expect(ids()).toEqual(["e3", "e2", "e1"]);
    vi.advanceTimersByTime(60_000);
    expect(ids()).toEqual(["e3", "e2", "e1"]);
  });

  test("a delete's toast: success, one id, a second delete replaces the first (T57 Q11)", () => {
    showDeleted("Template “Walk”");
    showDeleted("Tag “Work” and 2 nested tags");
    expect(ids()).toEqual([DELETE_TOAST]);
    expect(store.toasts.value[0]).toMatchObject({ kind: "success", title: "Deleted", description: "Tag “Work” and 2 nested tags" });
    vi.advanceTimersByTime(5000);
    expect(ids()).toEqual([]);
  });

  test("info and success close after 5s; an error stays", () => {
    store.show({ id: "i", kind: "info", title: "I" });
    store.show({ id: "s", kind: "success", title: "S" });
    store.show({ id: "e", kind: "error", title: "E" });
    vi.advanceTimersByTime(4999);
    expect(ids()).toEqual(["e", "s", "i"]);
    vi.advanceTimersByTime(1);
    expect(ids()).toEqual(["e"]);
    vi.advanceTimersByTime(60_000);
    expect(ids()).toEqual(["e"]);
  });

  test("the pointer on a toast stops the clock; moving off runs only what was left", () => {
    store.show({ id: "i", kind: "info", title: "I" });
    vi.advanceTimersByTime(3000);
    store.setPointerOn("i");
    vi.advanceTimersByTime(10_000);
    expect(ids()).toEqual(["i"]);
    store.setPointerOn(null);
    vi.advanceTimersByTime(1999);
    expect(ids()).toEqual(["i"]);
    vi.advanceTimersByTime(1);
    expect(ids()).toEqual([]);
  });

  test("a toast shown while focus is in the stack waits until focus leaves", () => {
    store.setFocusInside(true);
    store.show({ id: "s", kind: "success", title: "S" });
    vi.advanceTimersByTime(10_000);
    expect(ids()).toEqual(["s"]);
    store.setFocusInside(false);
    vi.advanceTimersByTime(5000);
    expect(ids()).toEqual([]);
  });

  test("posting again with the same id changes the toast and restarts its kind's timer", () => {
    store.show({ id: "x", kind: "error", title: "Saving" });
    vi.advanceTimersByTime(60_000);
    store.show({ id: "x", kind: "success", title: "Saved" });
    expect(store.toasts.value[0]).toMatchObject({ kind: "success", title: "Saved" });
    vi.advanceTimersByTime(4999);
    expect(ids()).toEqual(["x"]);
    vi.advanceTimersByTime(1);
    expect(ids()).toEqual([]);
  });

  test("the toast under the pointer removed by code ends the pause (no pointerleave comes; CHK-5)", () => {
    store.show({ id: "e", kind: "error", title: "E" });
    store.show({ id: "i", kind: "info", title: "I" });
    store.setPointerOn("e");
    vi.advanceTimersByTime(10_000);
    expect(ids()).toEqual(["i", "e"]); // paused
    store.dismiss("e"); // e.g. Home's load error cleared while the pointer rested on it
    vi.advanceTimersByTime(5000);
    expect(ids()).toEqual([]);
  });

  test("focus inside keeps the pause even when the pointer's toast goes", () => {
    store.show({ id: "e", kind: "error", title: "E" });
    store.show({ id: "i", kind: "info", title: "I" });
    store.setPointerOn("e");
    store.setFocusInside(true);
    store.dismiss("e");
    vi.advanceTimersByTime(10_000);
    expect(ids()).toEqual(["i"]);
  });

  test("a toast pushed out or dismissed takes its timer with it", () => {
    store.show({ id: "i", kind: "info", title: "I" });
    store.dismiss("i");
    store.show({ id: "i", kind: "error", title: "Back as an error" });
    vi.advanceTimersByTime(10_000);
    expect(ids()).toEqual(["i"]); // the old 5s timer did not close the new error
  });
});

describe("Home's load-error toast (INIT-7, CHK-2)", () => {
  beforeEach(async () => {
    clear();
    await freshDb();
    await Promise.all([useActivities().refresh(), usePlans().refresh()]);
  });
  afterEach(() => {
    clear();
    vi.restoreAllMocks();
  });

  const homeToast = () => store.toasts.value.find((t) => t.id === HOME_LOAD_TOAST);

  test("the description names each failed part; nothing failed → none", () => {
    expect(homeLoadDescription([{ part: "Activities", error: null }])).toBeNull();
    expect(homeLoadDescription([{ part: "Activities", error: "locked" }, { part: "Plans", error: "gone" }])).toBe(
      "Nothing was changed or lost. Activities: locked · Plans: gone",
    );
  });

  test("a failed activities read shows the toast; a good read closes it; leaving Home closes it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const scope = effectScope();
    scope.run(() => useHomeLoadToast());
    expect(homeToast()).toBeUndefined();

    await getDb().execute("DROP TABLE activity_object_categories");
    await useActivities().refresh();
    await Promise.resolve();
    expect(homeToast()).toMatchObject({ kind: "error", title: "Couldn't load your timeline" });
    expect(homeToast()?.description).toMatch(/^Nothing was changed or lost\. Activities: .*activity_object_categories/);

    await freshDb();
    await useActivities().refresh();
    await Promise.resolve();
    expect(homeToast()).toBeUndefined();

    await getDb().execute("DROP TABLE plan_instance_members");
    await usePlans().refresh();
    await Promise.resolve();
    expect(homeToast()?.description).toMatch(/Plans: /);
    scope.stop();
    expect(homeToast()).toBeUndefined(); // Home closed: its message goes with it
  });

  test("Home opening with an error already there shows it at once", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await getDb().execute("DROP TABLE plan_instance_members");
    await usePlans().refresh();
    const scope = effectScope();
    scope.run(() => useHomeLoadToast());
    expect(homeToast()?.description).toMatch(/Plans: /);
    scope.stop();
  });
});

describe("Settings' export and import toasts (Q7, CHK-3)", () => {
  const imported: ImportResult = {
    path: "C:/x.json",
    mode: "merge",
    stats: {
      activitiesInserted: 12, activitiesUpdated: 3, activitiesSkipped: 0,
      categoriesInserted: 0, categoriesUpdated: 0, categoriesSkipped: 0,
      templatesInserted: 0, templatesUpdated: 0, templatesSkipped: 0,
      groupsInserted: 1, groupsUpdated: 0, groupsSkipped: 0,
      plansInserted: 0, plansUpdated: 0, plansSkipped: 2,
    },
  };

  test("export: cancelled is info, done is success with the counts and path", () => {
    expect(exportToast(null)).toEqual({ id: TRANSFER_TOAST, kind: "info", title: "Export cancelled" });
    const file = { path: "C:/out.json", activityCount: 5, categoryCount: 1, templateCount: 2, groupCount: 3, limitedMembers: 0 };
    expect(exportToast(file)).toEqual({
      id: TRANSFER_TOAST,
      kind: "success",
      title: "Export done",
      description: "5 activities, 3 groups to C:/out.json",
    });
    expect(exportToast({ ...file, limitedMembers: 2 })).toMatchObject({
      kind: "info", description: expect.stringContaining("2 adjusted in the file only"),
    });
  });

  test("import: cancelled is info; done is success with the counts", () => {
    expect(importToast(null, [])).toMatchObject({ kind: "info", title: "Import cancelled" });
    expect(importToast(imported, [{ part: "Tags", error: null }])).toEqual({
      id: TRANSFER_TOAST,
      kind: "success",
      title: "Merge import done",
      description: "Activities +12 / ~3 / skip 0; groups +1 / ~0 / skip 0; plans +0 / ~0 / skip 2",
    });
  });

  test("import written but a reload failed: an error naming only the stores that failed", () => {
    const t = importToast({ ...imported, mode: "replace" }, [
      { part: "Tags", error: "locked" },
      { part: "Templates", error: null },
      { part: "Group members", error: "gone" },
    ]);
    expect(t).toEqual({
      id: TRANSFER_TOAST,
      kind: "error",
      title: "Replace import written, but reloading failed",
      description: "Tags: locked · Group members: gone",
    });
  });

  test("a failed export or import is an error with the message", () => {
    expect(transferFailedToast("Import", new Error("bad file"))).toEqual({
      id: TRANSFER_TOAST,
      kind: "error",
      title: "Import failed",
      description: "bad file",
    });
  });
});
