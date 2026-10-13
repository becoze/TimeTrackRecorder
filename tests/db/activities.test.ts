// DB smoke + characterization (V3.3 T31): real SQL on in-memory SQLite via tests/support/sqlPlugin.ts.
import { beforeEach, describe, expect, test } from "vitest";
import { freshDb } from "../support/db";
import {
  createActivity,
  hardDeleteActivity,
  listActivities,
  listActivitiesByCategory,
  listAllActivities,
  listCategoryActivityJoins,
  softDeleteActivity,
  updateActivity,
} from "../../src/lib/db/activities";
import { createCategory } from "../../src/lib/db/categories";
import { COLOUR_CYCLE } from "../../src/lib/timeline/colourCycle";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { getDb } from "../../src/lib/db/client";
import { failNextBatchAt } from "../support/tauriCore";

const S = "2026-01-01T00:00:00.000Z";
const E = "2026-01-01T01:00:00.000Z";

beforeEach(freshDb);

describe("activities", () => {
  test("create fills defaults and cycles colour", async () => {
    const a = await createActivity({ start_at: S, end_at: E });
    const b = await createActivity({ start_at: S, end_at: E, topic: "Read" });
    expect(a).toMatchObject({ topic: "untitled", colour: COLOUR_CYCLE[0], category_ids: [], deleted_at: null });
    expect(b.colour).toBe(COLOUR_CYCLE[1]);
    expect(a.uuid).not.toBe(b.uuid);
  });

  test("update patches only given fields; null clears colour and note", async () => {
    const a = await createActivity({ start_at: S, end_at: E, note: "n", colour: "#AAAAAA" });
    const u = await updateActivity(a.id, { topic: "New", colour: null });
    expect(u).toMatchObject({ topic: "New", colour: null, note: "n", start_at: S, end_at: E });
    expect(u.updated_at >= a.updated_at).toBe(true);
  });

  test("CQ-1.2 / CQ-1.3: tags live only in the join table; every reader returns category_ids in pick order", async () => {
    const work = await createCategory({ name: "Work" });
    const home = await createCategory({ name: "Home" });
    const a = await createActivity({ start_at: S, end_at: E });
    const other = await createActivity({ start_at: S, end_at: E });
    const u = await updateActivity(a.id, { category_ids: [home.id, work.id, home.id] });
    expect(u.category_ids).toEqual([home.id, work.id]); // pick order, de-duplicated
    expect((await listActivities()).map((r) => r.category_ids)).toEqual([[home.id, work.id], []]);
    expect((await listAllActivities()).find((r) => r.id === a.id)?.category_ids).toEqual([home.id, work.id]);
    expect((await listActivitiesByCategory(work.id)).map((r) => [r.id, r.category_ids])).toEqual([[a.id, [home.id, work.id]]]);
    const joins = await listCategoryActivityJoins(); // unordered: used for counts
    expect(joins).toHaveLength(2);
    expect(joins).toEqual(expect.arrayContaining([
      { category_id: home.id, activity_id: a.id },
      { category_id: work.id, activity_id: a.id },
    ]));
    // The old first-tag column is never written (dropped in T35).
    expect(await getDb().select("SELECT category_id FROM activity_objects ORDER BY id")).toEqual([{ category_id: null }, { category_id: null }]);
    expect((await updateActivity(a.id, { topic: "Keep tags" })).category_ids).toEqual([home.id, work.id]);
    expect((await updateActivity(a.id, { category_ids: [] })).category_ids).toEqual([]);
    expect(other.category_ids).toEqual([]);
  });

  test("CQ-5.6a: an edit with tags is one transaction — a failure keeps the old row and tags", async () => {
    const work = await createCategory({ name: "Work" });
    const home = await createCategory({ name: "Home" });
    const a = await createActivity({ start_at: S, end_at: E, topic: "Old" });
    await updateActivity(a.id, { category_ids: [home.id] });
    failNextBatchAt(2);
    await expect(updateActivity(a.id, { topic: "New", category_ids: [work.id, home.id] })).rejects.toThrow("injected failure");
    expect((await listActivities())[0]).toMatchObject({ topic: "Old", category_ids: [home.id] });
  });

  test("soft delete hides from live lists; hard delete removes the row and its tags", async () => {
    const work = await createCategory({ name: "Work" });
    const a = await createActivity({ start_at: S, end_at: E });
    const b = await createActivity({ start_at: S, end_at: E });
    await updateActivity(b.id, { category_ids: [work.id] });
    await softDeleteActivity(a.id);
    await hardDeleteActivity(b.id);
    expect(await listActivities()).toEqual([]);
    expect((await listAllActivities()).map((r) => [r.id, r.deleted_at != null])).toEqual([[a.id, true]]);
    expect(await listCategoryActivityJoins()).toEqual([]);
  });

  test("list order is start_at then id", async () => {
    const late = await createActivity({ start_at: E, end_at: E });
    const early = await createActivity({ start_at: S, end_at: E });
    expect((await listActivities()).map((r) => r.id)).toEqual([early.id, late.id]);
  });
});

describe("settings", () => {
  test("missing key is null; set upserts", async () => {
    expect(await getSetting("k")).toBeNull();
    await setSetting("k", "a");
    await setSetting("k", "b");
    expect(await getSetting("k")).toBe("b");
  });
});
