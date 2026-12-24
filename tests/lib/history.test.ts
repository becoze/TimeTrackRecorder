// The undo history core and step names (V3.4 T63): plain data, no DB.
import { describe, expect, test } from "vitest";
import {
  canRedo,
  canUndo,
  closeBurst,
  emptyHistory,
  forget,
  redoEntry,
  undoEntry,
  moveCursor,
  pathTo,
  record,
  type HistoryState,
} from "../../src/lib/history/history";
import { mergeSteps, planApply, trimStep, type Step, type WorkingSet } from "../../src/lib/history/step";
import { formatAmount, nameText, stepName } from "../../src/lib/history/stepName";
import type { ActivityObject } from "../../src/lib/models/types";

const add = (a: number, b: number) => a + b;
const push = (h: HistoryState<number>, v: number, key: string | null = null) => record(h, v, key, add);
const values = (h: HistoryState<number>) => h.entries.map((e) => e.value);

describe("history core", () => {
  test("records with a cursor; a new step drops the steps ahead", () => {
    let h = push(push(push(emptyHistory<number>(50), 1), 2), 3);
    expect([values(h), h.cursor]).toEqual([[1, 2, 3], 3]);
    h = moveCursor(h, 1);
    expect([canUndo(h), canRedo(h)]).toEqual([true, true]);
    h = push(h, 9);
    expect([values(h), h.cursor, canRedo(h)]).toEqual([[1, 9], 2, false]);
  });

  test("the cap drops the oldest and moves Start up (Q7a)", () => {
    let h = emptyHistory<number>(25);
    for (let i = 1; i <= 30; i++) h = push(h, i);
    expect([h.entries.length, h.entries[0].value, h.cursor]).toEqual([25, 6, 25]);
  });

  test("a burst merges steps with the same key until it closes (Q5)", () => {
    let h = push(push(emptyHistory<number>(50), 1, "topic:1"), 2, "topic:1");
    expect(values(h)).toEqual([3]);
    h = push(h, 4, "note:1");
    expect(values(h)).toEqual([3, 4]);
    h = push(closeBurst(h), 5, "note:1");
    expect(values(h)).toEqual([3, 4, 5]);
    h = push(moveCursor(moveCursor(h, 2), 3), 6, "note:1"); // an undo and redo close it too
    expect(values(h)).toEqual([3, 4, 5, 6]);
  });

  test("pathTo walks back from the newest on undo, forward on redo", () => {
    const h = moveCursor(push(push(push(push(emptyHistory<number>(50), 1), 2), 3), 4), 3);
    expect(pathTo(h, 1)).toMatchObject({ direction: "undo", entries: [{ value: 3 }, { value: 2 }] });
    expect(pathTo(h, 4)).toMatchObject({ direction: "redo", entries: [{ value: 4 }] });
    expect(pathTo(h, 99).entries).toHaveLength(1);
  });

  test("the entries an undo and a redo act on; forgetting the open burst closes it", () => {
    const h = moveCursor(push(push(emptyHistory<number>(50), 1), 2), 1);
    expect([undoEntry(h)?.value, redoEntry(h)?.value]).toEqual([1, 2]);
    expect([undoEntry(emptyHistory<number>(5)), redoEntry(push(emptyHistory<number>(5), 1))]).toEqual([null, null]);
    const burst = push(emptyHistory<number>(50), 1, "k");
    expect(forget(burst, (v) => v === 1)).toMatchObject({ entries: [], burstOpen: false });
    expect(forget(burst, () => false)).toBe(burst);
  });

  test("forget drops an entry and keeps the cursor on the same applied steps (Q3)", () => {
    const h = moveCursor(push(push(push(emptyHistory<number>(50), 1), 2), 3), 2);
    const f = forget(h, (v) => v === 1);
    expect([values(f), f.cursor]).toEqual([[2, 3], 1]);
  });
});

const row = (over: Partial<ActivityObject>): ActivityObject => ({
  id: 1,
  uuid: "u1",
  topic: "Reading",
  category_ids: [],
  colour: "#123456",
  start_at: "2026-01-01T09:00:00.000Z",
  end_at: "2026-01-01T10:00:00.000Z",
  note: null,
  parent_id: null,
  start_col: 0,
  end_col: 0,
  turn_min: null,
  start_slot: 0,
  end_slot: 0,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
  deleted_at: null,
  ...over,
});

const edit = (before: ActivityObject, after: ActivityObject): Step => ({
  rows: [{ table: "activity", id: before.id, before, after }],
  plans: [],
  hint: null,
});

const work = (...rows: ActivityObject[]): WorkingSet => ({
  activity: new Map(rows.map((r) => [r.id, r])),
  member: new Map(),
  plan: new Map(),
});

describe("steps", () => {
  test("a save of the same value is no step; a burst keeps the first before", () => {
    const a = row({});
    expect(trimStep(edit(a, { ...a, updated_at: "later" }))).toBeNull();
    const merged = mergeSteps(edit(a, row({ topic: "R" })), edit(row({ topic: "R" }), row({ topic: "Re" })));
    expect(merged.rows).toEqual([{ table: "activity", id: 1, before: a, after: row({ topic: "Re" }) }]);
  });

  test("merging respects first-seen order and keeps matching activity and member ids separate", () => {
    const start = row({});
    const end = row({ topic: "Last" });
    const other = { table: "member" as const, id: start.id, before: null, after: null };
    const first = edit(start, row({ topic: "First" }));
    const last = edit(row({ topic: "First" }), end);
    const merged = mergeSteps({ ...first, rows: [other, ...first.rows] }, last);
    expect(merged.rows).toEqual([other, { table: "activity", id: start.id, before: start, after: end }]);
  });

  test("a row changed since is skipped (Q2): a move, undone, then Doing, can't be redone", () => {
    const at9 = row({});
    const moved = row({ start_at: "2026-01-01T09:15:00.000Z", end_at: "2026-01-01T10:15:00.000Z" });
    const step = edit(at9, moved);
    expect(planApply(work(moved), [step], "undo")).toMatchObject({ skipped: [0], ops: [{ kind: "patch" }] });
    const doing = row({ end_at: "open" });
    const redo = planApply(work(doing), [step], "redo");
    expect([redo.skipped, redo.ops, redo.work.activity.get(1)]).toEqual([[1], [], doing]);
  });

  test("only the fields a step changed are checked and written (Q2, check CHK-1)", () => {
    const a = row({});
    const recoloured = row({ colour: "#000000" });
    const step = edit(a, recoloured);
    const doing = row({ colour: "#000000", end_at: "open", category_ids: [] });
    const undone = planApply(work(doing), [step], "undo");
    expect([undone.skipped, undone.ops]).toEqual([[0], [{ kind: "patch", table: "activity", id: 1, fields: { colour: "#123456" }, groupId: null }]]);
    expect(undone.work.activity.get(1)).toEqual({ ...doing, colour: "#123456" });
    const tagged = edit(a, row({ category_ids: [7] }));
    const stripped = row({ category_ids: [] });
    expect(planApply(work(stripped), [tagged], "undo").skipped).toEqual([1]);
  });

  test("undo of a draw tombstones, redo restores with every field", () => {
    const made = row({});
    const step: Step = { rows: [{ table: "activity", id: 1, before: null, after: made }], plans: [], hint: null };
    const undone = planApply(work(made), [step], "undo");
    expect([undone.ops[0].kind, undone.work.activity.has(1)]).toEqual(["tombstone", false]);
    const redone = planApply(undone.work, [step], "redo");
    expect(redone.ops[0]).toMatchObject({ kind: "restore", fields: { topic: "Reading", start_col: 0 } });
  });
});

describe("plan steps", () => {
  const plan = { id: 3, uuid: "p", name: "Morning", origin_at: "2026-01-01T09:00:00.000Z", updated_at: "x", deleted_at: null, member_ids: [1] };
  const shifted = { ...plan, origin_at: "2026-01-01T09:30:00.000Z" };
  const later = { ...plan, origin_at: "2026-01-01T10:00:00.000Z" };

  test("a merged plan keeps its first before; plans play back and skip like rows", () => {
    const one: Step = { rows: [], plans: [{ id: 3, before: plan, after: shifted }], hint: null };
    const two: Step = { rows: [], plans: [{ id: 3, before: shifted, after: later }], hint: null };
    const merged = mergeSteps(one, two);
    expect(merged.plans).toEqual([{ id: 3, before: plan, after: later }]);
    const live: WorkingSet = { activity: new Map(), member: new Map(), plan: new Map([[3, later]]) };
    expect(planApply(live, [merged], "undo").ops).toEqual([{ kind: "planOrigin", id: 3, originAt: plan.origin_at }]);
    expect(planApply({ ...live, plan: new Map([[3, shifted]]) }, [merged], "undo").ops).toEqual([]);
    const gone: Step = { rows: [], plans: [{ id: 3, before: plan, after: null }], hint: null };
    const undone = planApply({ ...live, plan: new Map() }, [gone], "undo");
    expect(undone.ops).toEqual([{ kind: "planRestore", plan }]);
    expect(planApply(undone.work, [gone], "redo").ops).toEqual([{ kind: "planDissolve", id: 3 }]);
  });
});

describe("step names (Q24)", () => {
  const tag = (id: number) => (id === 7 ? "Work" : "Rest");
  const name = (step: Step) => nameText(stepName(step, tag));
  const a = row({});

  test("amounts", () => {
    expect([formatAmount(15), formatAmount(-65), formatAmount(1560), formatAmount(0)]).toEqual([
      "+15 min",
      "−1 h 5 min",
      "+1 d 2 h",
      "+0 min",
    ]);
  });

  test("time changes", () => {
    expect(name(edit(a, row({ start_at: "2026-01-01T09:15:00.000Z", end_at: "2026-01-01T10:15:00.000Z" })))).toBe('Move +15 min for "Reading"');
    expect(name(edit(a, row({ start_at: "2026-01-01T08:55:00.000Z" })))).toBe('Start −5 min for "Reading"');
    expect(name(edit(a, row({ end_at: "2026-01-01T10:10:00.000Z" })))).toBe('End +10 min for "Reading"');
    expect(name(edit(a, row({ end_at: a.start_at })))).toBe('To Dot for "Reading"');
    expect(name(edit(a, row({ start_col: 2, end_col: 2 })))).toBe('Column for "Reading"');
  });

  test("fields, tags, hints, creates and deletes", () => {
    expect(name(edit(a, row({ topic: "Deep work" })))).toBe('Rename to "Deep work" for "Reading"');
    expect(name(edit(a, row({ category_ids: [7] })))).toBe('+ tag Work for "Reading"');
    expect(name(edit(row({ category_ids: [7, 8] }), row({ category_ids: [9] })))).toBe('+1 −2 tags for "Reading"');
    expect(name({ ...edit(a, row({ topic: "X", colour: "#000000" })), hint: { verb: "template", name: "Deep" } })).toBe('Template Deep for "X"');
    expect(name({ rows: [{ table: "activity", id: 1, before: null, after: a }], plans: [], hint: null })).toBe('New for "Reading"');
    expect(name({ rows: [{ table: "activity", id: 1, before: a, after: null }], plans: [], hint: null })).toBe('Delete "Reading"');
  });

  test("a junction moved as a whole: both activities, the selected one first, by its station's move (T65 Q42, Q63)", () => {
    const b = row({ id: 2, topic: "Writing", start_at: "2026-01-01T10:00:00.000Z", end_at: "2026-01-01T11:00:00.000Z" });
    const moved = (min: number, extra: ActivityObject[] = []): Step => {
      const t = (iso: string) => new Date(Date.parse(iso) + min * 60_000).toISOString();
      const changes = [
        { table: "activity" as const, id: 1, before: a, after: row({ end_at: t(a.end_at) }) },
        { table: "activity" as const, id: 2, before: b, after: { ...b, start_at: t(b.start_at) } },
        ...extra.map((r) => ({ table: "activity" as const, id: r.id, before: r, after: r })),
      ];
      return { rows: changes, plans: [], hint: { verb: "junction", ownerId: 2, station: "start" } };
    };
    expect(name(moved(-3))).toBe('Junction "Writing" / "Reading" −3 min');
    expect(name(moved(0))).toBe('Junction "Writing" / "Reading" column');
    expect(name(moved(5, [row({ id: 3, topic: "Call" })]))).toBe('Junction "Writing" / "Reading" +5 min (+1)');
    expect(name({ ...moved(5), rows: moved(5).rows.slice(0, 1) })).toBe("Edit (1)"); // never one alone
  });

  test("the station menus' Straighten and Auto turn name their activity (T66 Q18, T67 Q22)", () => {
    const step = (verb: "straighten" | "autoTurn"): Step => ({ ...edit(a, row({ start_col: 2, end_col: 2 })), hint: { verb } });
    expect([name(step("straighten")), name(step("autoTurn"))].map((n) => n.split(" ")[0])).toEqual(["Straighten", "Auto"]);
    expect(name(step("autoTurn"))).toMatch(/^Auto turn for /);
  });

  test("a Sort or Curve style: its kind, its name and how many moved (T67 Q22)", () => {
    const step = (id: "pack" | "metro"): Step => ({ ...edit(a, row({ start_col: 2, end_col: 2 })), hint: { verb: "style", id, count: 12 } });
    expect([name(step("pack")), name(step("metro"))]).toEqual(["Sort - Straight pack (12)", "Curve - Compact metro (12)"]);
  });

  test("plans", () => {
    const plan = { id: 3, uuid: "p", name: "Morning", origin_at: "2026-01-01T09:00:00.000Z", updated_at: "x", deleted_at: null, member_ids: [1, 2] };
    const gone = (r: ActivityObject) => ({ table: "activity" as const, id: r.id, before: r, after: null });
    expect(name({ rows: [], plans: [{ id: 3, before: plan, after: null }], hint: null })).toBe("Ungroup");
    expect(name({ rows: [gone(a), gone(row({ id: 2 }))], plans: [{ id: 3, before: plan, after: null }], hint: null })).toBe("Delete plan Morning (2)");
    expect(name({ rows: [], plans: [{ id: 3, before: plan, after: { ...plan, origin_at: "2026-01-01T09:30:00.000Z" } }], hint: null })).toBe("Plan Morning +30 min");
    expect(name({ rows: [], plans: [{ id: 3, before: null, after: plan }], hint: null })).toBe("Insert plan Morning");
  });
});
