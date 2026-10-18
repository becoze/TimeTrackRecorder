// Plan store (V3.3 T38): reads from memory, writes without reloads, memory equals the DB.
// Store state lives at module level, so each test re-syncs the stores with its fresh DB.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freshDb } from "../support/db";
import { callsOf } from "../support/ipcLog";
import { createPlan } from "../support/plans";
import { failNextBatchAt } from "../support/tauriCore";
import { createActivity, listActivities } from "../../src/lib/db/activities";
import { createCategory } from "../../src/lib/db/categories";
import { createGroup, insertMember, updateGroupName } from "../../src/lib/db/groups";
import { listLivePlans } from "../../src/lib/db/planInstances";
import { DOING_END } from "../../src/lib/timeline/doing";
import { useActivities } from "../../src/composables/useActivities";
import { usePlans } from "../../src/composables/usePlans";

const S = "2026-01-01T00:00:00.000Z";
const E = "2026-01-01T01:00:00.000Z";

/** Two activities (one Doing) in a plan, both stores loaded. */
async function seed() {
  const a = await createActivity({ start_at: S, end_at: E, topic: "A" });
  const b = await createActivity({ start_at: E, end_at: DOING_END, topic: "B" });
  const other = await createActivity({ start_at: S, end_at: E, topic: "Other" });
  const p = await createPlan("Plan", S, [a.id, b.id]);
  await Promise.all([useActivities().refresh(), usePlans().refresh()]);
  return { a, b, other, p };
}

/** Both stores hold exactly what the DB holds. */
async function expectStoresMatchDb() {
  expect(useActivities().activities.value).toEqual(await listActivities());
  expect(usePlans().plans.value).toEqual(await listLivePlans());
}

beforeEach(async () => {
  await freshDb();
  await useActivities().select(null);
});
afterEach(() => {
  vi.useRealTimers();
});

describe("reads come from memory (CQ-1.9)", () => {
  test("linkOf / planOf / membersOf make no calls", async () => {
    const { a, b, other, p } = await seed();
    const plans = usePlans();
    let read: unknown;
    expect(await callsOf(async () => {
      read = [plans.linkOf(a.id), plans.linkOf(other.id), plans.planOf(b.id)?.name, plans.membersOf(p.id).map((r) => r.topic)];
    })).toEqual([]);
    expect(read).toEqual([p.id, null, "Plan", ["A", "B"]]);
  });
});

describe("writes update memory without reloads (CQ-5.2a–c, CQ-2.3)", () => {
  test("shift: one call; members and origin mirrored, Doing stays open, stamps match", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-02T00:00:00.000Z"));
    const { b, p } = await seed();
    expect(await callsOf(() => usePlans().shift(p.id, 45 * 60_000))).toEqual(["db_batch"]);
    await expectStoresMatchDb();
    expect(useActivities().activities.value.find((r) => r.id === b.id)?.end_at).toBe(DOING_END);
    expect(usePlans().plans.value[0].origin_at).toBe("2026-01-01T00:45:00.000Z");
  });

  test("ungroup: one call; activities stay", async () => {
    const { a, p } = await seed();
    expect(await callsOf(() => usePlans().ungroup(p.id))).toEqual(["db_batch"]);
    await expectStoresMatchDb();
    expect(usePlans().linkOf(a.id)).toBeNull();
    expect(useActivities().activities.value).toHaveLength(3);
  });

  test("delete one: one call; the plan dissolves, only that activity goes, selection clears", async () => {
    const { a, b } = await seed();
    await useActivities().select(a.id);
    expect(await callsOf(() => usePlans().deleteOne(a.id))).toEqual(["db_batch"]);
    await expectStoresMatchDb();
    expect(useActivities().selectedId.value).toBeNull();
    expect(usePlans().linkOf(b.id)).toBeNull();
  });

  test("delete all: one call; every member goes", async () => {
    const { other, p } = await seed();
    expect(await callsOf(() => usePlans().deleteAll(p.id))).toEqual(["db_batch"]);
    await expectStoresMatchDb();
    expect(useActivities().activities.value.map((r) => r.id)).toEqual([other.id]);
  });

  test("insert group: activities with tags and the plan land in memory as in the DB", async () => {
    await Promise.all([useActivities().refresh(), usePlans().refresh()]);
    const tag = await createCategory({ name: "Work" });
    const g = await createGroup();
    await updateGroupName(g.id, "Morning");
    await insertMember(g.id, { topic: "Run", colour: "#111111", note: null, category_ids: [tag.id], offset_min: 30, duration_min: 30 });
    await insertMember(g.id, { topic: "Wake", colour: "#222222", note: null, category_ids: [], offset_min: 0, duration_min: 0 });
    const first = await usePlans().insertGroup(g.id);
    expect(first.topic).toBe("Wake");
    await expectStoresMatchDb();
    expect(usePlans().membersOf(usePlans().plans.value[0].id).map((r) => [r.topic, r.category_ids])).toEqual([
      ["Run", [tag.id]],
      ["Wake", []],
    ]);
  });

  test("a failed write throws and leaves both stores unchanged", async () => {
    const { p } = await seed();
    const before = [useActivities().activities.value, usePlans().plans.value];
    failNextBatchAt(1);
    await expect(usePlans().shift(p.id, 60_000)).rejects.toThrow("injected failure");
    failNextBatchAt(1);
    await expect(usePlans().deleteAll(p.id)).rejects.toThrow("injected failure");
    expect([useActivities().activities.value, usePlans().plans.value]).toEqual(before);
    await expectStoresMatchDb();
  });
});
