// The upgrade's placement on the database (V3.4 T62): rows without station columns are placed in
// the order this device showed, without stamping them; the old lane keys are then deleted.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { freshDb } from "../support/db";
import { callsOf } from "../support/ipcLog";
import { placeUnplacedLines } from "../../src/composables/linePlacement";
import { createActivity, listActivities, updateActivity } from "../../src/lib/db/activities";
import { createGroup, insertMember, listLiveMembers } from "../../src/lib/db/groups";
import { GROUP_LANES_KEY, HOME_LANES_KEY } from "../../src/lib/timeline/canvasKit/lanePrefs";

const store = new Map<string, string>();
beforeEach(async () => {
  await freshDb();
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
    removeItem: (k: string) => store.delete(k),
  });
});
afterEach(() => vi.unstubAllGlobals());

const T = (hh: string) => `2026-09-14T${hh}:00.000Z`;

describe("placeUnplacedLines", () => {
  test("places activities and members in the saved order, stamps nothing, deletes the keys", async () => {
    const a = await createActivity({ start_at: T("00:00"), end_at: T("02:00") });
    const b = await createActivity({ start_at: T("01:00"), end_at: T("03:00") });
    const g = await createGroup();
    const m1 = await insertMember(g.id, { topic: "Run", colour: "#123456", note: null, category_ids: [], offset_min: 0, duration_min: 60 });
    const m2 = await insertMember(g.id, { topic: "Walk", colour: "#123456", note: null, category_ids: [], offset_min: 30, duration_min: 60 });
    store.set(HOME_LANES_KEY, JSON.stringify({ [b.uuid]: 0, [a.uuid]: 1 }));
    store.set(GROUP_LANES_KEY, JSON.stringify({ [m2.uuid]: 0 }));
    const stamps = (await listActivities()).map((r) => r.updated_at);

    expect(await placeUnplacedLines()).toBe(4);

    const rows = await listActivities();
    expect(rows.map((r) => [r.id, r.start_col, r.end_col, r.turn_min])).toEqual([
      [a.id, 1, 1, null],
      [b.id, 0, 0, null],
    ]);
    expect(rows.map((r) => r.updated_at)).toEqual(stamps);
    const members = await listLiveMembers(g.id);
    expect(members.map((m) => [m.id, m.start_col, m.end_col])).toEqual([
      [m1.id, 1, 1],
      [m2.id, 0, 0],
    ]);
    expect([...store.keys()]).toEqual([]);
  });

  test("placed rows stay; a later unplaced row takes the leftmost free column", async () => {
    const a = await createActivity({ start_at: T("00:00"), end_at: T("02:00") });
    await updateActivity(a.id, { start_col: 0, end_col: 0 });
    const late = await createActivity({ start_at: T("01:00"), end_at: T("01:30") });
    expect(await placeUnplacedLines()).toBe(1);
    expect((await listActivities()).find((r) => r.id === late.id)).toMatchObject({ start_col: 1, end_col: 1 });
  });

  test("placing costs five round trips: two counts, the two lists, one batch (PERF-2)", async () => {
    await createActivity({ start_at: T("00:00"), end_at: T("02:00") });
    const g = await createGroup();
    await insertMember(g.id, { topic: "Run", colour: "#123456", note: null, category_ids: [], offset_min: 0, duration_min: 60 });
    expect(await callsOf(placeUnplacedLines)).toEqual(["select", "select", "select", "select", "db_batch"]);
  });

  test("a Line alone beside an empty centre moves in, stamped nothing; one beside a main lane stays (V3.4 T75 Q12)", async () => {
    const lone = await createActivity({ start_at: T("00:00"), end_at: T("01:00"), start_col: 0, end_col: 0, start_slot: 1, end_slot: 1 });
    const main = await createActivity({ start_at: T("05:00"), end_at: T("06:00"), start_col: 0, end_col: 0 });
    const beside = await createActivity({ start_at: T("05:30"), end_at: T("06:30"), start_col: 0, end_col: 0, start_slot: -1, end_slot: -1 });
    const g = await createGroup();
    const m = await insertMember(g.id, { topic: "Run", colour: "#123456", note: null, category_ids: [], offset_min: 0, duration_min: 60, start_col: 1, end_col: 1, start_slot: -1, end_slot: -1 });
    const stamps = (await listActivities()).map((r) => r.updated_at);

    expect(await callsOf(placeUnplacedLines)).toEqual(["select", "select", "select", "select", "db_batch"]);

    const rows = await listActivities();
    expect(rows.map((r) => [r.id, r.start_slot, r.end_slot])).toEqual([
      [lone.id, 0, 0],
      [main.id, 0, 0],
      [beside.id, -1, -1],
    ]);
    expect(rows.map((r) => r.updated_at)).toEqual(stamps);
    const [mm] = await listLiveMembers(g.id);
    expect([mm.start_slot, mm.end_slot, mm.updated_at]).toEqual([0, 0, m.updated_at]);
  });

  test("only Lines beside a main lane: the lists read, nothing written", async () => {
    await createActivity({ start_at: T("05:00"), end_at: T("06:00"), start_col: 0, end_col: 0 });
    await createActivity({ start_at: T("05:30"), end_at: T("06:30"), start_col: 0, end_col: 0, start_slot: -1, end_slot: -1 });
    expect(await callsOf(placeUnplacedLines)).toEqual(["select", "select", "select"]);
  });

  test("with every row placed it only counts: two reads, no write", async () => {
    const a = await createActivity({ start_at: T("00:00"), end_at: T("02:00"), start_col: 2, end_col: 2 });
    expect(a.start_col).toBe(2);
    expect(await callsOf(placeUnplacedLines)).toEqual(["select", "select"]);
  });
});
