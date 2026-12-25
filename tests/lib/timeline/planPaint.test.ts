// Home's plan wash and Doing charges (V3.3 T41, moved out of TimelineCanvas).
import { beforeAll, describe, expect, test } from "vitest";
import { chargeLive, lineContainsNow, paintCharges } from "../../../src/lib/timeline/doingPaint/charges";
import { DOING_END } from "../../../src/lib/timeline/doing";
import { paintPlanMark } from "../../../src/lib/timeline/planMark";
import { paintPlanEntry, washNode, washPlanColour, type PlanEntry } from "../../../src/lib/timeline/planPaint";
import type { ActivityObject } from "../../../src/lib/models/types";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());

const metrics = { dotR: 8, headR: 10, roundFrac: 0.28, lineW: 10, ringW: 3.5 };

const planEntry = (patch: Partial<PlanEntry>): PlanEntry => ({
  spine: 110,
  drawY0: 100,
  drawY1: 200,
  isDot: false,
  discAtStart: true,
  discAtEnd: true,
  startAbs: 600,
  endAbs: 700,
  nowAbs: 500,
  yNow: 50,
  colour: "#000000",
  selected: false,
  selectAccent: "#da291c",
  shadowColour: "rgba(26,26,24,0.35)",
  metrics,
  ...patch,
});

const arcs = (log: string[]) => log.filter((l) => l.startsWith("arc(")).length;

describe("plan wash", () => {
  test("a short mark at rest, the whole bent member and its lock when selected", () => {
    const quiet = recordingCtx();
    paintPlanMark(quiet.ctx, planEntry({}), "grey", false, false);
    expect(quiet.log).toContain("lineTo(96,108)");
    expect(quiet.log).not.toContain("fill()");
    const selected = recordingCtx();
    const rail = [{ x: 110, y: 100 }, { x: 110, y: 130 }, { x: 150, y: 170 }, { x: 150, y: 200 }];
    paintPlanMark(selected.ctx, planEntry({ rail }), "red", true, true);
    expect(selected.log).toContain("lineTo(136,200)");
    expect(selected.log).toContain("roundRect(84,98,10,8,2)");
    expect(selected.log).toContain("restore()");
    const dot = recordingCtx();
    paintPlanMark(dot.ctx, planEntry({ isDot: true }), "grey", false, false);
    expect(arcs(dot.log)).toBe(1);
  });

  test("a quiet ongoing Line keeps its future portion and no Doing head", () => {
    const { ctx, log } = recordingCtx();
    expect(paintPlanEntry(ctx, planEntry({ nowAbs: 650, yNow: 150, quiet: true }))).toBeNull();
    expect(log).toContain("moveTo(110,150)");
  });

  test("washed colour: 40% toward white; anything but #rrggbb is kept", () => {
    expect(washPlanColour("#000000")).toBe("rgb(102, 102, 102)");
    expect(washPlanColour("#ffffff")).toBe("rgb(255, 255, 255)");
    expect(washPlanColour("red")).toBe("red");
    const node = washNode({
      minutes: 0,
      cx: 0,
      lane: 0,
      ownerId: 1,
      localIds: new Set([1]),
      segments: [{ colour: "#000000" } as never],
      joiningActive: false,
    });
    expect(node.segments[0].colour).toBe("rgb(102, 102, 102)");
  });

  test("a future Line: washed rail, both discs, select rings when selected", () => {
    const { ctx, log } = recordingCtx();
    expect(paintPlanEntry(ctx, planEntry({ selected: true }))).toBeNull();
    expect(log).toContain("strokeStyle=rgb(102, 102, 102)");
    expect(arcs(log)).toBe(4);
  });

  test("a future Dot: one washed disc; a past one: nothing", () => {
    const future = recordingCtx();
    paintPlanEntry(future.ctx, planEntry({ isDot: true, endAbs: 600 }));
    expect(arcs(future.log)).toBe(1);
    const past = recordingCtx();
    paintPlanEntry(past.ctx, planEntry({ isDot: true, startAbs: 400, endAbs: 400 }));
    expect(past.log).toEqual([]);
  });

  test("a Line containing now: future part washed, elapsed part as Doing, wrapped ends returned", () => {
    const { ctx, log } = recordingCtx();
    const wrap = paintPlanEntry(ctx, planEntry({ startAbs: 600, endAbs: 700, nowAbs: 650, yNow: 150 }));
    expect(wrap).toEqual({ wrapStart: true, wrapEnd: true });
    expect(log).toContain("moveTo(110,150)"); // washed rail from now to the end
    const past = recordingCtx();
    expect(paintPlanEntry(past.ctx, planEntry({ startAbs: 300, endAbs: 400 }))).toBeNull();
    expect(past.log).toEqual([]);
  });
});

const ao = (patch: Partial<ActivityObject>): ActivityObject => ({
  id: 1,
  uuid: "u1",
  topic: "x",
  category_ids: [],
  colour: null,
  start_at: "2026-10-19T00:00:00.000Z",
  end_at: "2026-10-19T02:00:00.000Z",
  note: null,
  parent_id: null,
  start_col: null,
  end_col: null,
  turn_min: null,
  start_slot: 0,
  end_slot: 0,
  created_at: "",
  updated_at: "",
  deleted_at: null,
  ...patch,
});

describe("Doing charges", () => {
  const at = Date.parse("2026-10-19T01:00:00.000Z");

  test("a stored Line contains now only between its ends; a Doing or deleted row never does", () => {
    expect(lineContainsNow(ao({}), at)).toBe(true);
    expect(lineContainsNow(ao({}), Date.parse("2026-10-19T03:00:00.000Z"))).toBe(false);
    expect(lineContainsNow(ao({ end_at: DOING_END }), at)).toBe(false);
    expect(lineContainsNow(ao({ deleted_at: "x" }), at)).toBe(false);
  });

  test("a Doing paints a sending charge from its start-day spine; idle Lines paint nothing", () => {
    const { ctx, log } = recordingCtx();
    const spines: number[] = [];
    const doing = ao({ id: 7, end_at: DOING_END });
    const idle = ao({ id: 8, start_at: "2020-01-01T00:00:00.000Z", end_at: "2020-01-01T01:00:00.000Z" });
    expect(chargeLive([idle])).toBe(false);
    expect(chargeLive([doing])).toBe(true);
    paintCharges({
      ctx,
      candidates: [idle, doing],
      liveSpan: () => ({ startAbs: 0, endAbs: 120 }),
      spineX: (row, startAbs) => {
        spines.push(row.id, startAbs);
        return 110;
      },
      wrapOf: () => ({ wrapStart: true, wrapEnd: false }),
      yView: (abs) => abs * 2,
      nowAbs: 60,
      nowMs: 0,
      colourFallback: "#2b6cb0",
      metrics,
    });
    expect(spines).toEqual([7, 0]);
    expect(log.length).toBeGreaterThan(0);
  });
});
