import { describe, expect, test } from "vitest";
import type { ActivityObject } from "../../src/lib/models/types";
import { buildDaySummary } from "../../src/lib/review/daySummary";
import { activityRail, railSpacing, railLevels, type ActivityRail } from "../../src/lib/review/activityRail";
import { paintActivityRail } from "../../src/lib/review/paintActivityRail";
import { recordingCtx } from "../support/canvas";
import { localDateMinutesToUtcIso } from "../../src/lib/timeline/aoInterval";
import { gapGhosts } from "../../src/lib/timeline/gapGhosts";

const date = "2026-10-01";
const at = (m: number) => localDateMinutesToUtcIso(date, m);
const now = new Date(at(840));
function ao(id: number, start: number, end: number | null, col: number, last = col): ActivityObject {
  return {
    id, uuid: String(id), topic: `Activity ${id}`, category_ids: [], colour: `colour${id}`,
    start_at: at(start), end_at: end === null ? "open" : at(end), note: null, parent_id: null,
    start_col: col, end_col: last, turn_min: null, start_slot: 0, end_slot: 0,
    created_at: "", updated_at: "", deleted_at: null,
  };
}
function rail(rows: ActivityObject[], gaps = false) {
  const empty = gaps ? gapGhosts(rows.map(a => ({
    id: a.id, startAt: a.start_at, endAt: a.end_at,
    span: {
      startAbs: (Date.parse(a.start_at) - Date.parse(at(0))) / 60000 + 1440,
      endAbs: (Date.parse(a.end_at) - Date.parse(at(0))) / 60000 + 1440,
      startCol: a.start_col!, endCol: a.end_col!, startSlot: 0, endSlot: 0, turnMin: null,
    },
  })), 1440 + 840, 60).filter(g => g.first) : [];
  return activityRail(buildDaySummary(rows, date, [], now), new Map(rows.map(a => [a.id, a])), now, empty, 1440);
}

test("Group rails join relative stations without a real calendar date", () => {
  const rows = [ao(1, 0, 30, 0), ao(2, 30, 60, 0)];
  const members = rows.map((r, i) => ({ ...r, offset_min: 1440 + 30 * i, duration_min: 30, group_id: 1, sort_order: null }));
  const { routes } = activityRail(buildDaySummary(rows, date, [], now), new Map(members.map(m => [m.id, m])), now, [], 0);
  expect(routes[0].to.minute).toBe(1470);
  expect(routes[0].to).toBe(routes[1].from);
});

describe("Home Activities", () => {
  test("real stations connect across slots, but a shared clock label or an adjacent row never suffices", () => {
    const early = ao(2, 60, 120, 0);
    early.end_at = new Date(Date.parse(early.end_at) - 1000).toISOString();
    const { routes: [a,b,c,d] } = rail([
      ao(4, 180, 240, 6), { ...ao(1, 0, 60, 0), end_slot: -1 }, early, ao(3, 120, 180, 0),
    ]);
    expect(a.to).toBe(b.from);
    expect(a.lane).toBe(b.lane);
    expect(b.to).not.toBe(c.from);
    expect(c.before).toBe(16);
    expect(c.to).not.toBe(d.from);
    expect(c.lane).not.toBe(d.lane);
  });

  test.each([1, -1])("the straight route through a fork and merge follows the canvas, direction %i", direction => {
    const side = 10 + direction * 4;
    const { routes: [walk,main,branch,parallel,back,notes], lanes } = rail([
      ao(1, 480, 525, 10), ao(2, 525, 645, 10), ao(3, 525, 585, 10, side),
      ao(4, 555, 585, 10 + direction * 8), ao(5, 585, 645, side, 10), ao(6, 645, 690, 10),
    ]);
    expect(lanes).toBe(3);
    expect(walk.to).toBe(branch.from);
    expect(walk.to.lane).toBe(main.lane);
    expect(main.from).toBe(walk.to);
    expect(branch.lane - main.lane).toBe(direction);
    expect(parallel.lane - branch.lane).toBe(direction);
    expect(parallel.to).not.toBe(back.from);
    expect(branch.to).toBe(back.from);
    expect(back.to).toBe(notes.from);
    expect(notes.from.lane).toBe(main.lane);
    expect(notes.from.upper.map(m => m.id)).toEqual(direction === 1 ? [2,5] : [5,2]);
  });

  test("an equal split has a centred station, even with two equal colours", () => {
    const { routes: [a,b,c] } = rail([ao(1, 10, 20, 3), ao(2, 20, 60, 3, 1), { ...ao(3, 20, 60, 3, 5), colour: "colour2" }]);
    expect(a.to.lane).toBe((b.lane + c.lane) / 2);
    expect(a.lane).toBe(a.to.lane);
    expect(a.from.lane).toBe(a.lane);
    expect(a.to.lower.map(m => m.id)).toEqual([2,3]);
  });

  test("a turned Line continues from its arrival column at a fork", () => {
    const { routes: [stem,side,main] } = rail([ao(1, 10, 20, 2, 0), ao(2, 20, 50, 0, 2), ao(3, 20, 60, 0)]);
    expect(stem.to.lane).toBe(main.lane);
    expect(stem.to.lane).not.toBe(side.lane);
  });

  test("a Dot sharing a junction belongs to the ring, without taking an extra lane", () => {
    const day = rail([ao(1, 0, 30, 1), ao(2, 30, 30, 1), ao(3, 30, 60, 1)]);
    const { routes: [before,dot,after], lanes } = day;
    expect(lanes).toBe(1);
    expect(dot.from).toBe(before.to);
    expect(after.from).toBe(dot.to);
    expect(dot.from.dots.map(m => m.id)).toEqual([2]);
    expect(draw(day, 256).levels.get(30)).toBe(80);
  });

  test("an equal merge continues from the centre and never displaces an independent Line", () => {
    const pair = [ao(1, 10, 40, 0, 1), ao(2, 10, 40, 2, 1), ao(3, 40, 70, 1)];
    const merged = rail(pair).routes[2];
    expect(merged.from.lane).toBe(0.5);
    expect(merged.lane).toBe(0.5);
    const { routes: [left, right, parallel, after] } = rail([...pair, ao(4, 11, 60, 5)]);
    expect(left.lane).toBeLessThan(parallel.lane);
    expect(right.lane).toBeLessThan(parallel.lane);
    expect(after.lane).toBeLessThan(parallel.lane);
  });

  test("an unplaced row cannot invent a junction in column zero", () => {
    const { routes: [a,b] } = rail([ao(1, 10, 40, 0), { ...ao(2, 40, 90, 0), start_col: null, end_col: null }]);
    expect(a.to).not.toBe(b.from);
    expect(a.lane).not.toBe(b.lane);
  });

  test("a gap follows the last name in an overlap but starts at the actual end station", () => {
    const { routes: [long,short,dot] } = rail([ao(1, 680, 760, 0), ao(2, 690, 700, 1), ao(3, 790, 790, 1)], true);
    expect(long.gap).toBeUndefined();
    expect(short.gap?.ghost.from.id).toBe(long.row.id);
    expect(short.gap?.ghost.to.id).toBe(dot.row.id);
    expect(dot.from).toBe(dot.to);
    expect(dot.gap?.ghost.to.id).toBeNull();
  });

  test("midnight clipping creates no junction and a newly started Doing has room for its arrow", () => {
    const { routes: [a,b,c,d] } = rail([ao(1,-60,80,1), ao(2,0,65,1), ao(3,840,null,0), ao(4,900,1540,0)]);
    expect(a.from).not.toBe(b.from);
    expect(a.from.minute).toBe(-60);
    expect(c.to.minute).toBeGreaterThan(c.from.minute);
    expect(d.to.minute).toBe(1540);
  });

  test("five lanes leave name space at the narrowest width", () => {
    expect(railSpacing(256, 3).width).toBe(68);
    expect(railSpacing(210, 2).step).toBe(12);
    expect(railSpacing(144, 3).step).toBe(10);
    expect(railSpacing(102, 5).width).toBeLessThanOrEqual(51);
    expect(railSpacing(102, 14).width).toBeLessThanOrEqual(51);
  });
});

function draw(day: ActivityRail, width: number, hovered: number | null = null) {
  const { ctx, log } = recordingCtx();
  let y = 8;
  const boxes = day.routes.map(r => {
    const top = y + r.before;
    y = top + 48 + (r.gap ? 32 + r.beforeGap : 0);
    return { top, height: 48 };
  });
  const bottom = y + day.tail;
  paintActivityRail(ctx, day, {
    spacing: railSpacing(width, day.lanes), boxes, bottom, colours: { surface: "paper", muted: "grey" },
    hovered, muted: id => id === 2,
  });
  return { log, levels: railLevels(day, boxes, bottom) };
}

describe("drawing the Activities rail", () => {
  test("cancelling quick add restores the 13-minute dotted gap between uncoloured Lines", () => {
    const before = { ...ao(1, 604, 627, 1), colour: null };
    const after = { ...ao(2, 640, 689, 1), colour: null };
    const added = ao(3, 627, 640, 1);
    const activities: ActivityObject[] = [before, after];
    const original = draw(rail(activities, true), 256).log;
    activities.push(added);
    const filled = draw(rail(activities, true), 256, added.id).log;
    const restored = draw(rail(activities.filter(a => a.id !== added.id), true), 256).log;
    expect(filled).not.toContain("setLineDash([0.25,5])");
    expect(filled).toContain("strokeStyle=colour3");
    expect(filled).toContain("strokeStyle=grey");
    expect(restored).toContain("setLineDash([0.25,5])");
    expect(restored).not.toContain("strokeStyle=colour3");
    expect(restored).toEqual(original);
  });

  test("a gap whose first station belonged to yesterday has no row to attach to today", () => {
    const day = rail([ao(1, -30, 0, 0), ao(2, 13, 60, 0)], true);
    expect(day.routes).toHaveLength(1);
    expect(day.routes[0].gap).toBeUndefined();
    expect(draw(day, 256).log).not.toContain("setLineDash([0.25,5])");
  });

  test("the emphasis stays beside its name, with a paper centre and two colour halves at the join", () => {
    const day = rail([ao(1, 5, 55, 0), ao(2, 55, 120, 0)]);
    const { log } = draw(day, 256);
    expect(log).toContain("lineWidth=7");
    expect(log).toContain("moveTo(16,23)");
    expect(log).toContain("lineTo(16,41)");
    expect(log).toContain("globalAlpha=0.19");
    const joint = log.slice(log.indexOf("arc(16,56,3.95,0,6.28)"));
    expect(joint).toContain("fillStyle=paper");
    expect(joint.indexOf("strokeStyle=colour1")).toBeGreaterThan(0);
    expect(joint.indexOf("strokeStyle=colour2")).toBeGreaterThan(joint.indexOf("strokeStyle=colour1"));
    expect(joint).toContain("arc(16,56,3.95,3.14,0,boolean)");
  });

  test("hover thickens the branch, while Doing uses the canvas head at either width", () => {
    const day = rail([ao(1, -65, 30, 0), ao(2, 30, 150, 0), ao(3, 30, 90, 0, 1),
      ao(4, 90, 150, 1, 0), ao(5, 150, null, 0)]);
    const { log } = draw(day, 144, 3);
    expect(log).toContain("lineWidth=3.38");
    expect(log).toContain("lineWidth=5");
    expect(log.filter(s => s.startsWith("bezierCurveTo"))).toHaveLength(2);
    expect(log).toContain("fillStyle=colour5");
    expect(draw(day, 256).log.some(s => s.startsWith("quadraticCurveTo"))).toBe(true);
  });

  test("a standalone Dot has no bar, with one dotted interval on each side and room for the earlier end", () => {
    const day = rail([ao(1, 680, 760, 0), ao(2, 690, 700, 1), { ...ao(3, 790, 790, 1), colour: null }], true);
    const { log, levels } = draw(day, 256);
    expect(levels.get(700)).toBe(104);
    expect(levels.get(760)).toBe(120);
    expect(log.filter(s => s === "lineWidth=7")).toHaveLength(2);
    expect(log.filter(s => s === "setLineDash([0.25,5])")).toHaveLength(2);
    expect(log).toContain("arc(32,176,4.7,0,6.28)");
    expect(draw(day, 128, 2).log).toContain("globalAlpha=0.2");
  });

  test("same-role junctions split both halves and distinct end times stay separate after the last name", () => {
    const day = rail([ao(1, 0, 20, 0), ao(2, 0, 20, 0, 1), ao(3, 10, 30, 2), ao(4, 10, 30, 3, 2)]);
    const { log, levels } = draw(day, 256);
    expect(day.tail).toBe(16);
    expect(levels.get(30)! - levels.get(20)!).toBe(16);
    expect(log.filter(s => s === "strokeStyle=colour1")).toHaveLength(4);
    expect(log.filter(s => s === "strokeStyle=colour4")).toHaveLength(4);
  });
});
