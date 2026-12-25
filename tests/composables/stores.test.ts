// Stores (V3.3 T37): one pattern, settings through useSetting, errors thrown, no reload-after-write.
// Store state lives at module level, so each test re-syncs the stores with its fresh DB.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freshDb } from "../support/db";
import { callsOf } from "../support/ipcLog";
import { failNextBatchAt } from "../support/tauriCore";
import { getDb } from "../../src/lib/db/client";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { listActivities } from "../../src/lib/db/activities";
import { listLiveCategories } from "../../src/lib/db/categories";
import { listLiveTemplates } from "../../src/lib/db/templates";
import { DOING_END } from "../../src/lib/timeline/doing";
import { prefersReducedMotion } from "../../src/lib/timeline/spring";
import { useActivities } from "../../src/composables/useActivities";
import { useCategories } from "../../src/composables/useCategories";
import { useTemplates } from "../../src/composables/useTemplates";
import { useCreateMethod } from "../../src/composables/useCreateMethod";
import { useGroupCreateMethod } from "../../src/composables/useGroupCreateMethod";
import { useReduceMotion } from "../../src/composables/useReduceMotion";
import { useRightClickExit } from "../../src/composables/useRightClickExit";

const S = "2026-01-01T00:00:00.000Z";
const E = "2026-01-01T01:00:00.000Z";

beforeEach(async () => {
  await freshDb();
  await Promise.all([useActivities().refresh(), useCategories().refresh(), useTemplates().refresh()]);
  await useActivities().select(null);
});
afterEach(() => {
  vi.useRealTimers();
});

/** Settings writes fail from here on (the table is gone). */
async function breakSettings() {
  await getDb().execute("DROP TABLE app_settings");
}

describe("settings (CQ-1.5, CQ-3.5)", () => {
  test("defaults before a value is stored; load reads what is stored", async () => {
    await setSetting("create_method", "precision");
    await setSetting("right_click_exit", "off");
    await Promise.all([
      useCreateMethod().load(),
      useGroupCreateMethod().load(),
      useRightClickExit().load(),
      useReduceMotion().load(),
    ]);
    expect(useCreateMethod().createMethod.value).toBe("precision");
    expect(useGroupCreateMethod().createMethod.value).toBe("draw"); // its own key
    expect(useRightClickExit().rightClickExit.value).toBe(false);
    expect(useReduceMotion().reduceMotion.value).toBe(false);
  });

  test("a save stores the value; the two create methods keep their own Precision flag", async () => {
    const home = useCreateMethod();
    home.precisionBusy.value = true;
    useGroupCreateMethod().precisionBusy.value = true;
    await home.setCreateMethod("precision");
    expect(await getSetting("create_method")).toBe("precision");
    expect(home.precisionBusy.value).toBe(false);
    expect(useGroupCreateMethod().precisionBusy.value).toBe(true);
    useGroupCreateMethod().precisionBusy.value = false;
  });

  test("a failed save reverts the value and throws; springs follow the reverted value", async () => {
    const reduce = useReduceMotion();
    await reduce.setReduceMotion(false);
    expect(prefersReducedMotion()).toBe(false);
    await breakSettings();
    await expect(reduce.setReduceMotion(true)).rejects.toThrow("app_settings");
    expect(reduce.reduceMotion.value).toBe(false);
    expect(prefersReducedMotion()).toBe(false);
    const exit = useRightClickExit();
    const before = exit.rightClickExit.value;
    await expect(exit.setRightClickExit(!before)).rejects.toThrow();
    expect(exit.rightClickExit.value).toBe(before);
  });

  test("successive failed saves restore the last loaded setting, even after two rapid changes", async () => {
    const exit = useRightClickExit();
    await setSetting("right_click_exit", "off");
    await exit.load();
    await breakSettings();
    const results = await Promise.allSettled([exit.setRightClickExit(true), exit.setRightClickExit(false)]);
    expect(results.map(r => r.status)).toEqual(["rejected", "rejected"]);
    expect(exit.rightClickExit.value).toBe(false);
  });

  test("a failed load throws (boot shows it)", async () => {
    await breakSettings();
    await expect(useRightClickExit().load()).rejects.toThrow("app_settings");
  });
});

describe("activities store (CQ-2.1, CQ-2.4, CQ-5.5)", () => {
  test("load reads once per session; refresh re-reads", async () => {
    // beforeEach refreshed, so the store counts as loaded.
    expect(await callsOf(() => Promise.all([useActivities().load(), useActivities().load()]))).toEqual([]);
    expect(await callsOf(() => useActivities().refresh())).toEqual(["select"]);
  });

  test("start and stop Doing", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(E));
    const store = useActivities();
    const a = await store.create({ start_at: S, end_at: S });
    expect((await store.startDoing(a.id, { inPlan: false })).end_at).toBe(DOING_END);
    expect((await store.stopDoing(a.id)).end_at).toBe(E);
    expect(store.activities.value.find((r) => r.id === a.id)?.end_at).toBe(E);
  });

  test("a turned Line keeps its bend where it is when Doing starts (V3.4 T62 Q33b)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(E));
    const store = useActivities();
    const turned = await store.create({ start_at: S, end_at: E });
    await store.update(turned.id, { start_col: 0, end_col: 2 });
    const minutes = (Date.parse(E) - Date.parse(S)) / 60_000;
    expect((await store.startDoing(turned.id, { inPlan: false })).turn_min).toBe(Math.round(minutes / 2));
    const straight = await store.create({ start_at: S, end_at: E });
    expect((await store.startDoing(straight.id, { inPlan: false })).turn_min).toBeNull();
  });

  test("a new Line drawn across columns is saved turned, each station landed as a station drop (V3.4 T73 Q2)", async () => {
    const store = useActivities();
    const L = "2026-01-01T02:00:00.000Z";
    const drawn = await store.create({ start_at: S, end_at: L, start_col: 1, start_slot: 1, end_col: 3, end_slot: -1 });
    expect(drawn).toMatchObject({ start_col: 1, end_col: 3, start_slot: 0, end_slot: 0, turn_min: null }); // centred, bend in the middle
    expect((await listActivities()).find((r) => r.id === drawn.id)).toMatchObject({ start_col: 1, end_col: 3 });
    await store.update(drawn.id, { topic: "Kept" }); // past the silent discard
    // Column 3 taken after the bend: the next Line's end shares it in its free slot nearest the aim.
    const next = await store.create({ start_at: S, end_at: L, start_col: 0, end_col: 3, end_slot: 1 });
    expect(next).toMatchObject({ start_col: 0, start_slot: 0, end_col: 3, end_slot: 1 });
    // One column asked: straight, as before.
    expect(await store.create({ start_at: S, end_at: L, start_col: 5, end_col: 5 })).toMatchObject({ start_col: 5, end_col: 5 });
  });

  test("a Line put between two activities keeps their columns, slots and exact times, so it joins both (V3.4 T80 Q12, R1, R2)", async () => {
    const store = useActivities();
    const stopped = "2026-01-01T01:00:27.500Z"; // a Doing stops at odd seconds
    const L = "2026-01-01T02:00:00.000Z";
    const span = { start_at: stopped, end_at: L, start_col: 1, start_slot: 1, end_col: 3, end_slot: -1 };
    expect(await store.create(span, { joined: true })).toMatchObject(span);
    // The same asked of a drawn Line: the centre, when it is free.
    expect(await store.create({ ...span, start_col: 7, end_col: 9 })).toMatchObject({ start_slot: 0, end_slot: 0 });
  });

  test("QA-N15: a future activity can't start Doing; at exactly now it can", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(S));
    const store = useActivities();
    const future = await store.create({ start_at: E, end_at: E });
    const before = await callsOf(() => expect(store.startDoing(future.id, { inPlan: false })).rejects.toThrow("future activity"));
    expect(before).toEqual([]); // refused before any write
    expect(store.activities.value.find((r) => r.id === future.id)?.end_at).toBe(E);
    const atNow = await store.create({ start_at: S, end_at: E });
    expect((await store.startDoing(atNow.id, { inPlan: false })).end_at).toBe(DOING_END);
  });

  test("QA-N19: the store refuses a plan member, before any write", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(E));
    const store = useActivities();
    const member = await store.create({ start_at: S, end_at: S });
    const calls = await callsOf(() => expect(store.startDoing(member.id, { inPlan: true })).rejects.toThrow("plan member"));
    expect(calls).toEqual([]);
    expect(store.activities.value.find((r) => r.id === member.id)?.end_at).toBe(S);
  });

  test("QA-N15: stopping a Doing that hasn't started makes a Dot at its start", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(S));
    const store = useActivities();
    const saved = await store.create({ start_at: E, end_at: DOING_END }); // as saved before the fix
    expect(await store.stopDoing(saved.id)).toMatchObject({ start_at: E, end_at: E });
  });

  test("a failed write throws and leaves the store as it was", async () => {
    const store = useActivities();
    const { create: createTag } = useCategories();
    const tag = await createTag({ name: "Work" });
    const a = await store.create({ start_at: S, end_at: E, topic: "Old" });
    failNextBatchAt(1);
    await expect(store.update(a.id, { topic: "New", category_ids: [tag.id] })).rejects.toThrow("injected failure");
    expect(store.activities.value.find((r) => r.id === a.id)).toMatchObject({ topic: "Old", category_ids: [] });
  });

  test("showSaveError keeps the message for the editor's error line", () => {
    const store = useActivities();
    vi.spyOn(console, "error").mockImplementation(() => {});
    store.showSaveError(new Error("disk full"), "Direct manip save failed");
    expect(store.saveError.value).toBe("disk full");
    store.saveError.value = null;
  });
});

describe("category create / move update the store from the write (T45, QA-N14)", () => {
  test("rows match a fresh DB read after each write, with no reload", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(S));
    const cats = useCategories();
    const created: number[] = [];
    for (const name of ["A", "B", "C"]) {
      const calls = await callsOf(async () => {
        created.push((await cats.create({ name })).id);
      });
      expect(calls).toEqual(["select", "select"]); // next position, the insert returning its row
    }
    const [a, , c] = created;
    await cats.create({ name: "A1", parent_id: a });
    expect(cats.categories.value).toEqual(await listLiveCategories());

    vi.setSystemTime(new Date(E));
    expect(await callsOf(() => cats.move(c, null, a))).toEqual(["select", "db_batch"]); // C to the front: no reload
    expect(cats.categories.value).toEqual(await listLiveCategories());
    expect(await callsOf(() => cats.move(c, a, null))).toEqual(["select", "db_batch"]); // under A, last
    expect(cats.categories.value).toEqual(await listLiveCategories());
    expect(cats.categories.value.find((r) => r.id === c)).toMatchObject({ parent_id: a, sort_order: 2, updated_at: E });
  });
});

describe("category delete patches the other stores (CQ-5.2d)", () => {
  test("rows match a fresh DB read, stamps included, with no reload", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(S));
    const cats = useCategories();
    const work = await cats.create({ name: "Work" });
    const dev = await cats.create({ name: "Dev", parent_id: work.id });
    const keep = await cats.create({ name: "Keep" });
    const acts = useActivities();
    const tagged = await acts.create({ start_at: S, end_at: E, topic: "Tagged" });
    await acts.update(tagged.id, { category_ids: [keep.id, dev.id] });
    await acts.create({ start_at: S, end_at: E, topic: "Untouched" });
    const tpls = useTemplates();
    const tpl = await tpls.create();
    await tpls.update(tpl.id, { category_ids: [work.id] });
    vi.setSystemTime(new Date(E));
    const calls = await callsOf(() => cats.remove(work.id));
    expect(calls).toEqual(["select", "select", "db_batch"]); // tree + member tags (in parallel), the delete; no reloads
    expect(acts.activities.value).toEqual(await listActivities());
    expect(tpls.templates.value).toEqual(await listLiveTemplates());
    expect(acts.activities.value.find((r) => r.id === tagged.id)).toMatchObject({ category_ids: [keep.id], updated_at: E });
  });
});

describe("Library reorder and group sizes (V3.4 T55)", () => {
  test("a template reorder is one write, mirrored in the store in the new order", async () => {
    const t = useTemplates();
    const [a, b, c] = [await t.create(), await t.create(), await t.create()];
    const calls = await callsOf(() => t.reorder([c.id, a.id, b.id]));
    expect(calls).toEqual(["db_batch"]);
    expect(t.templates.value.map((x) => x.id)).toEqual([c.id, a.id, b.id]);
    expect((await listLiveTemplates()).map((x) => x.id)).toEqual([c.id, a.id, b.id]);
  });

  test("a group reorder is mirrored; each group's size reads its members", async () => {
    const { useGroupTemplates } = await import("../../src/composables/useGroupTemplates");
    const { insertMember } = await import("../../src/lib/db/groups");
    const g = useGroupTemplates();
    await g.refresh();
    const [a, b] = [await g.create(), await g.create()];
    await g.reorder([b.id, a.id]);
    expect(g.groups.value.map((x) => x.id)).toEqual([b.id, a.id]);
    const run = { topic: "Run", colour: "#123456", note: null, category_ids: [] };
    await insertMember(a.id, { ...run, offset_min: 0, duration_min: 30 });
    await insertMember(a.id, { ...run, offset_min: 60, duration_min: 140 });
    await insertMember(b.id, { ...run, offset_min: 0, duration_min: 60 });
    expect(await g.sizes()).toEqual({ [a.id]: "2 members · 3h 20m", [b.id]: "1 member · 1h" });
  });

  test("a group with no members is just its count", async () => {
    const { useGroupTemplates } = await import("../../src/composables/useGroupTemplates");
    const g = useGroupTemplates();
    await g.refresh();
    const a = await g.create();
    expect((await g.sizes())[a.id]).toBe("0 members");
  });
});
