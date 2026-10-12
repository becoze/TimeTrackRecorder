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
  listCategoryIdsForActivity,
  softDeleteActivity,
  updateActivity,
} from "../../src/lib/db/activities";
import { createCategory } from "../../src/lib/db/categories";
import { COLOUR_CYCLE } from "../../src/lib/timeline/colourCycle";
import { getSetting, setSetting } from "../../src/lib/db/settings";

const S = "2026-01-01T00:00:00.000Z";
const E = "2026-01-01T01:00:00.000Z";

beforeEach(freshDb);

describe("activities", () => {
  test("create fills defaults and cycles colour", async () => {
    const a = await createActivity({ start_at: S, end_at: E });
    const b = await createActivity({ start_at: S, end_at: E, topic: "Read" });
    expect(a).toMatchObject({ topic: "untitled", colour: COLOUR_CYCLE[0], category_id: null, deleted_at: null });
    expect(b.colour).toBe(COLOUR_CYCLE[1]);
    expect(a.uuid).not.toBe(b.uuid);
  });

  test("update patches only given fields; null clears colour and note", async () => {
    const a = await createActivity({ start_at: S, end_at: E, note: "n", colour: "#AAAAAA" });
    const u = await updateActivity(a.id, { topic: "New", colour: null });
    expect(u).toMatchObject({ topic: "New", colour: null, note: "n", start_at: S, end_at: E });
    expect(u.updated_at >= a.updated_at).toBe(true);
  });

  test("PINNED: CQ-1.2 — tags live in the join table AND a first-tag column", async () => {
    const work = await createCategory({ name: "Work" });
    const home = await createCategory({ name: "Home" });
    const a = await createActivity({ start_at: S, end_at: E });
    const u = await updateActivity(a.id, { category_ids: [home.id, work.id, home.id] });
    expect(await listCategoryIdsForActivity(a.id)).toEqual([home.id, work.id]); // pick order, de-duplicated
    expect(u.category_id).toBe(home.id); // the second copy
    const legacy = await updateActivity(a.id, { category_id: work.id }); // CQ-1.3: second input name
    expect(await listCategoryIdsForActivity(a.id)).toEqual([work.id]);
    expect(legacy.category_id).toBe(work.id);
    expect(await listCategoryActivityJoins()).toEqual([{ category_id: work.id, activity_id: a.id }]);
    expect((await listActivitiesByCategory(work.id)).map((r) => r.id)).toEqual([a.id]);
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
