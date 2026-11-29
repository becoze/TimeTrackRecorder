// Characterization: pins today's behaviour (V3.3 T31). Zone: Australia/Sydney.
import { describe, expect, test } from "vitest";
import type { ActivityObject, GroupTemplateMember } from "../../../src/lib/models/types";
import {
  addMinutesIso,
  buildPomodoroRows,
  countdownFace,
  groupSpanMinutes,
  planDragCommit,
  pomodoroFits,
  snapNowIso,
  type PomodoroDraft,
} from "../../../src/lib/timeline/planMath";
import { formatRelHourLabel, formatRelStamp } from "../../../src/lib/timeline/relAxis";
import {
  activityBlocks,
  formatMemberRange,
  GROUP_IMPORT_DURATION_MIN,
  GROUP_MAX_ABS_MIN,
  GROUP_SPAN_DAYS,
  importStampOffset,
  latestMinutes,
  memberKind,
  startDayNumber,
  trackedMinutes,
} from "../../../src/lib/timeline/group";
import { maxLabelWidth } from "../../../src/lib/timeline/labelLayout";
import { COLOUR_CYCLE, nextColour } from "../../../src/lib/timeline/colourCycle";
import { localDateMinutesToUtcIso } from "../../../src/lib/timeline/aoInterval";

const member = (id: number, offset_min: number, duration_min: number): GroupTemplateMember => ({
  id,
  uuid: `m${id}`,
  group_id: 1,
  topic: `m${id}`,
  colour: "#000",
  note: null,
  offset_min,
  duration_min,
  start_col: null,
  end_col: null,
  turn_min: null,
  start_slot: 0,
  end_slot: 0,
  sort_order: id,
  updated_at: "",
  deleted_at: null,
  category_ids: [],
});

const ao = (id: number, start_at: string, end_at: string, topic = `t${id}`): ActivityObject => ({
  id,
  uuid: `u${id}`,
  topic,
  category_ids: [],
  colour: null,
  start_at,
  end_at,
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
});

describe("planMath", () => {
  test("planDragCommit: a plan member's move snaps the delta to the zoom's unit; its ends don't resize (T41, T60)", () => {
    const m = { originStartAbs: 600, originEndAbs: 660, previewStartAbs: 607.3 };
    expect(planDragCommit({ ...m, mode: "move" }, 1)).toEqual({ startAbs: 607, endAbs: 667 });
    expect(planDragCommit({ ...m, mode: "move" }, 5)).toEqual({ startAbs: 605, endAbs: 665 });
    expect(planDragCommit({ ...m, mode: "dot" }, 5)).toEqual({ startAbs: 605, endAbs: 665 });
    expect(planDragCommit({ ...m, mode: "resize-end" }, 1)).toBe("skip");
  });

  test("snapNowIso rounds local now to the nearest minute (T60)", () => {
    expect(snapNowIso(new Date(2026, 0, 1, 9, 7, 40))).toBe(localDateMinutesToUtcIso("2026-01-01", 9 * 60 + 8));
    expect(snapNowIso(new Date(2026, 0, 1, 9, 7, 20))).toBe(localDateMinutesToUtcIso("2026-01-01", 9 * 60 + 7));
    expect(snapNowIso(new Date(2026, 0, 1, 9, 8))).toBe(localDateMinutesToUtcIso("2026-01-01", 9 * 60 + 8));
  });

  test("addMinutesIso adds real minutes and rejects bad input", () => {
    expect(addMinutesIso("2026-01-01T00:00:00.000Z", 90)).toBe("2026-01-01T01:30:00.000Z");
    expect(() => addMinutesIso("nope", 1)).toThrow("Bad instant");
  });

  test("groupSpanMinutes = latest end - earliest start", () => {
    expect(groupSpanMinutes([])).toBe(0);
    expect(groupSpanMinutes([{ offset_min: 30, duration_min: 60 }, { offset_min: 200, duration_min: 0 }])).toBe(170);
  });

  const draft: PomodoroDraft = {
    workMin: 25,
    breakMin: 5,
    cycles: 3,
    lastBreak: false,
    focusTopic: "Focus",
    breakTopic: "Break",
    focusColour: "#f00",
    breakColour: "#0f0",
  };

  test("pomodoro rows: last break off drops the final Break; break 0 drops all", () => {
    const rows = buildPomodoroRows(draft, 60);
    expect(rows.map((r) => [r.topic, r.offset_min, r.duration_min])).toEqual([
      ["Focus", 60, 25],
      ["Break", 85, 5],
      ["Focus", 90, 25],
      ["Break", 115, 5],
      ["Focus", 120, 25],
    ]);
    expect(buildPomodoroRows({ ...draft, lastBreak: true }, 0)).toHaveLength(6);
    expect(buildPomodoroRows({ ...draft, breakMin: 0 }, 0)).toHaveLength(3);
  });

  test("pomodoroFits within the 7-day floor", () => {
    expect(pomodoroFits([])).toBe(false);
    expect(pomodoroFits(buildPomodoroRows(draft, 0))).toBe(true);
    expect(pomodoroFits(buildPomodoroRows(draft, GROUP_MAX_ABS_MIN - 10))).toBe(false);
  });

  test("countdown shows the leftmost Line that contains now (stored columns, V3.4 T62); Doing and Dots are ignored", () => {
    const now = new Date("2026-01-01T10:00:00.000Z");
    const placed = (row: ActivityObject, start_col: number | null, end_col = start_col, turn_min: number | null = null) => ({
      ...row,
      start_col,
      end_col,
      turn_min,
    });
    const long = ao(1, "2026-01-01T09:00:00.000Z", "2026-01-01T11:30:15.000Z", "Long");
    const short = ao(2, "2026-01-01T09:30:00.000Z", "2026-01-01T10:20:00.000Z", "  ");
    const doing = ao(3, "2026-01-01T09:00:00.000Z", "open", "Doing");
    expect(countdownFace([placed(long, 0), placed(short, 1), placed(doing, 0)], now)).toEqual({ hms: "01:30:15", topic: "Long" });
    expect(countdownFace([placed(long, 1), placed(short, 0), doing], now)).toEqual({ hms: "00:20:00", topic: "untitled" });
    // A turned Line counts the side of its bend now is on: Long turns from 2 to 0 after 30 minutes.
    expect(countdownFace([placed(long, 2, 0, 30), placed(short, 1)], now)).toEqual({ hms: "01:30:15", topic: "Long" });
    expect(countdownFace([long, short], now)).toEqual({ hms: "01:30:15", topic: "Long" }); // unplaced: the earlier
    expect(countdownFace([ao(4, "2026-01-01T10:00:00.000Z", "2026-01-01T10:00:00.000Z")], now)).toBeNull();
  });
});

describe("relative axis labels", () => {
  test("hour ticks and stamps", () => {
    expect(formatRelHourLabel(0)).toBe("0h");
    expect(formatRelHourLabel(34 * 60)).toBe("1d 10h");
    expect(formatRelStamp(65)).toBe("1h 05m");
    expect(formatRelStamp(1440 + 100)).toBe("1 day and 1h 40m");
    expect(formatRelStamp(3 * 1440)).toBe("3 days and 0h");
    expect(formatRelStamp(-5)).toBe("0h");
  });
});

describe("group summary", () => {
  const ms = [member(1, 0, 60), member(2, 1440 + 360, 0), member(3, 30, 1440)];

  test("tracked = sum of lines; latest = last end", () => {
    expect(trackedMinutes(ms)).toBe(1500);
    expect(latestMinutes(ms)).toBe(1800); // the Day 2 Dot at 1440 + 360
    expect(latestMinutes([])).toBe(0);
  });

  test("day numbers are 1-based and capped to the 7-day floor", () => {
    expect([0, 1439, 1440, 99999].map(startDayNumber)).toEqual([1, 1, 2, GROUP_SPAN_DAYS]);
  });

  test("member range text: same day, cross day, Dot", () => {
    expect(formatMemberRange(member(1, 360, 360))).toBe("6h – 12h");
    expect(formatMemberRange(member(2, 360, 1440))).toBe("Day 1 6h – Day 2 6h");
    expect(formatMemberRange(member(3, 1440 + 90, 0))).toBe("1h 30m");
  });

  test("blocks group members by start day in offset order", () => {
    expect(activityBlocks(ms).map((b) => [b.day, b.members.map((m) => m.id)])).toEqual([
      [1, [1, 3]],
      [2, [2]],
    ]);
  });

  test("import stamp goes after the latest end, or parks at the floor's end", () => {
    expect(importStampOffset([{ offset_min: 0, duration_min: 62 }])).toBe(62); // whole minutes (T60; was 60)
    expect(importStampOffset([{ offset_min: GROUP_MAX_ABS_MIN - 10, duration_min: 0 }])).toBe(
      GROUP_MAX_ABS_MIN - GROUP_IMPORT_DURATION_MIN,
    );
  });
});

describe("label width and colour cycle", () => {
  test("label stops before the next spine that overlaps its band", () => {
    const base = { labelX: 100, bandY0: 0, bandY1: 20, canvasRight: 500, selfId: 1 };
    expect(maxLabelWidth({ ...base, obstacles: [] })).toBe(388);
    expect(maxLabelWidth({ ...base, obstacles: [{ x: 200, y0: 10, y1: 30, id: 2 }] })).toBe(90);
    expect(maxLabelWidth({ ...base, obstacles: [{ x: 200, y0: 30, y1: 40, id: 2 }] })).toBe(388);
    expect(maxLabelWidth({ ...base, obstacles: [{ x: 200, y0: 0, y1: 20, id: 1 }] })).toBe(388);
    expect(maxLabelWidth({ ...base, obstacles: [{ x: 105, y0: 0, y1: 20, id: 2 }] })).toBe(0);
  });

  test("nextColour cycles the Mid V2 pack, case-insensitive", () => {
    expect(nextColour(null)).toBe(COLOUR_CYCLE[0]);
    expect(nextColour(COLOUR_CYCLE[0].toLowerCase())).toBe(COLOUR_CYCLE[1]);
    expect(nextColour(COLOUR_CYCLE[COLOUR_CYCLE.length - 1])).toBe(COLOUR_CYCLE[0]);
    expect(nextColour("#123456")).toBe(COLOUR_CYCLE[0]);
  });
});

test("memberKind: a zero-length member is a Dot, any other a Line (T26)", () => {
  expect([memberKind({ duration_min: 0 }), memberKind({ duration_min: 30 })]).toEqual(["dot", "line"]);
});
