// Characterization: pins today's behaviour (V3.3 T31). Pure canvasKit parts shared by both canvases.
import { describe, expect, test } from "vitest";
import { visibleGridDays } from "../../../src/lib/timeline/canvasKit/bands";
import { snapAbsMinutes } from "../../../src/lib/timeline/canvasKit/clock";
import { clampGhostSpineX, laneOriginX, laneSpineX } from "../../../src/lib/timeline/canvasKit/laneGeometry";
import { finishDrawSpan, manipModeFromZone } from "../../../src/lib/timeline/canvasKit/finishSpan";
import { hitTestSpans } from "../../../src/lib/timeline/canvasKit/hitTest";
import { columnAtSpineX } from "../../../src/lib/timeline/canvasKit/laneSnap";
import { railOf, stationsOf } from "../../../src/lib/timeline/canvasKit/stations";
import { applySoftJoinSnap, softJoinContextFromManip } from "../../../src/lib/timeline/canvasKit/resolveManipCommit";
import { applyManipPreview } from "../../../src/lib/timeline/canvasKit/manipPreview";
import type { Clock, HitSpan, ManipState } from "../../../src/lib/timeline/canvasKit/types";

// Zoomed out: the coarse 5-minute unit (V3.4 T60); the fine unit has its own cases below.
const clock: Clock = {
  absAtY: (y) => y,
  snap: (abs) => snapAbsMinutes(abs, 5),
  clamp: (abs) => Math.max(0, Math.min(10_000, abs)),
  maxAbs: () => 10_000,
};

const manip = (patch: Partial<ManipState>): ManipState => ({
  id: 1,
  mode: "move",
  stationTime: "free",
  originStartAbs: 600,
  originEndAbs: 660,
  pointerOriginAbs: 620,
  previewStartAbs: 600,
  previewEndAbs: 660,
  previewSpineX: null,
  moved: true,
  laneMoved: false,
  ...patch,
});

describe("geometry and snapping", () => {
  test("lane X positions and ghost clamp", () => {
    expect(laneOriginX(0)).toBe(96);
    expect(laneSpineX(1)).toBe(96 + 64 + 14);
    expect(clampGhostSpineX(0, 600)).toBe(68 + 9.75); // a ring clear of the axis, left of column 0's left slot (T65 Q92)
    expect(clampGhostSpineX(100, 600)).toBe(100);
    expect(clampGhostSpineX(9999, 600)).toBe(582);
  });

  test("snapAbsMinutes: a 5-minute or (default) 1-minute grid, never negative, no day clamp", () => {
    expect([2, 3, -7, 1442.4].map((m) => snapAbsMinutes(m, 5))).toEqual([0, 5, 0, 1440]);
    expect([2.4, 2.6, -0.7, 1442.6].map((m) => snapAbsMinutes(m))).toEqual([2, 3, 0, 1443]);
  });

  test("a ≤6px click makes a Dot; longer drags make a Line", () => {
    expect(finishDrawSpan(601, 700, 3, 4, clock)).toEqual({ startAbs: 600, endAbs: 600 });
    expect(finishDrawSpan(601, 702, 0, 7, clock)).toEqual({ startAbs: 600, endAbs: 700 });
  });

  test("hit zone → manip mode", () => {
    expect(["endpoint-start", "expand-end", "dot", "body"].map((z) => manipModeFromZone(z, false))).toEqual([
      "resize-start",
      "resize-end",
      "dot",
      "move",
    ]);
    expect(manipModeFromZone("body", true)).toBe("dot");
  });
});

describe("visibleGridDays (T46: one rule for both canvases)", () => {
  const tops = (days: { index: number; top: number }[]) => days.map((d) => `${d.index}@${d.top}`);
  test("Home: days from the content top, a margin each side", () => {
    expect(tops(visibleGridDays(3500, 1000, 3000, 1, { offsetPx: 0, dayCount: 100 }))).toEqual(["0@-3500", "1@-500", "2@2500"]);
  });
  test("sandbox: days start below the spacer; never before Day 1 or past the last day", () => {
    expect(tops(visibleGridDays(0, 1000, 3000, 1, { offsetPx: 500, dayCount: 7 }))).toEqual(["0@500", "1@3500"]);
    expect(tops(visibleGridDays(20000, 1000, 3000, 2, { offsetPx: 500, dayCount: 7 }))).toEqual(["4@-7500", "5@-4500", "6@-1500"]);
  });
});

describe("hitTestSpans grid", () => {
  const line = (id: number, spineX: number, y0: number, y1: number, startMinutes: number, endMinutes: number, topic = "Topic"): HitSpan => ({
    id,
    isDot: false,
    spineX,
    y0,
    y1,
    bodyTop: y0,
    bodyBot: y1,
    topic,
    endHitR: 14,
    startMinutes,
    endMinutes,
  });
  const dot = (id: number, spineX: number, y: number, minutes: number): HitSpan => ({
    id,
    isDot: true,
    spineX,
    y0: y,
    y1: y,
    bodyTop: y,
    bodyBot: y,
    topic: "Dot",
    endHitR: 14,
    startMinutes: minutes,
    endMinutes: minutes,
  });
  const scenes: Record<string, HitSpan[]> = {
    "one line": [line(1, 110, 100, 300, 60, 180)],
    "one dot": [dot(1, 110, 200, 120)],
    "end meets start, same spine": [line(1, 110, 100, 200, 60, 120), line(2, 110, 200, 300, 120, 180)],
    "end meets start, two lanes": [line(1, 110, 100, 200, 60, 120), line(2, 174, 200, 300, 120, 180)],
    "line end meets dot, two lanes": [line(1, 110, 100, 200, 60, 120), dot(2, 174, 200, 120)],
  };

  test("every scene × pointer grid (expand handles on for id 1)", () => {
    const out: Record<string, string[]> = {};
    for (const [name, spans] of Object.entries(scenes)) {
      const hits: string[] = [];
      for (let y = 70; y <= 330; y += 10)
        for (const x of [96, 110, 124, 140, 174, 200, 260]) {
          const h = hitTestSpans(x, y, spans, { showExpand: (id) => id === 1 });
          if (h) hits.push(`${x},${y}:${h.id}/${h.zone}`);
        }
      out[name] = hits;
    }
    expect(out).toMatchSnapshot();
  });

  test("a press on a junction in one slot picks by height, the ending station on top; dead centre, the selected one's, else the later start (V3.4 T65 Q3, Q109)", () => {
    const spans = scenes["end meets start, same spine"];
    const none = { showExpand: () => false };
    expect([hitTestSpans(110, 196, spans, none), hitTestSpans(110, 204, spans, none)]).toEqual([
      { id: 1, zone: "endpoint-end" },
      { id: 2, zone: "endpoint-start" },
    ]);
    expect(hitTestSpans(110, 204, spans, { ...none, selectedId: 1 })).toEqual({ id: 2, zone: "endpoint-start" }); // height wins
    expect(hitTestSpans(110, 200, spans, { ...none, selectedId: 1 })).toEqual({ id: 1, zone: "endpoint-end" });
    expect(hitTestSpans(110, 200, spans, { ...none, selectedId: 7 })).toEqual({ id: 2, zone: "endpoint-start" });
    // Two ends at one minute, dead centre, nothing selected: the first of them.
    const ends = [line(1, 110, 100, 200, 60, 120), line(2, 110, 120, 200, 72, 120)];
    expect(hitTestSpans(110, 200, ends, none)).toMatchObject({ zone: "endpoint-end" });
  });

  // V3.3 T43 Step 0: junction branches the grid above doesn't reach, pinned before the refactor.
  test("T43 gap cases", () => {
    const cases: [string, HitSpan[], number, number][] = [
      ["two starts at one minute, pointer above them (no end to prefer)", [line(1, 110, 200, 300, 120, 180), line(2, 120, 200, 300, 120, 180)], 115, 195],
      ["two ends at one minute, pointer below them (no start to prefer)", [line(1, 110, 100, 200, 60, 120), line(2, 120, 100, 200, 60, 120)], 115, 205],
      ["nearest touches at different minutes (no junction; falls back to the span)", [line(1, 110, 100, 200, 60, 120), line(2, 110, 205, 300, 123, 180)], 110, 202],
    ];
    expect(
      cases.map(([name, spans, x, y]) => {
        const h = hitTestSpans(x, y, spans, { showExpand: () => false });
        const got = h ? h.id + "/" + h.zone : "none";
        return `${name} → ${got}`;
      }),
    ).toMatchSnapshot();
  });
});

describe("column at a drop (V3.4 T62)", () => {
  test("a spine X maps to the column under it, before any nudge to a free one", () => {
    expect(columnAtSpineX(110)).toBe(0);
    expect(columnAtSpineX(50)).toBe(0);
    expect(columnAtSpineX(laneSpineX(3))).toBe(3);
    // Rounded about the main lane (V3.4 T75 Q1): the switch halfway between two main lanes, 32px each side.
    expect(columnAtSpineX(laneSpineX(3) - 31)).toBe(3);
    expect(columnAtSpineX(laneSpineX(3) - 33)).toBe(2);
    expect(columnAtSpineX(laneSpineX(3) + 31)).toBe(3);
    expect(columnAtSpineX(laneSpineX(3) + 33)).toBe(4);
  });
});

describe("manip preview and commit", () => {
  test("soft-join context only once moved", () => {
    expect(softJoinContextFromManip(null)).toBeNull();
    expect(softJoinContextFromManip(manip({ moved: false }))).toBeNull();
    expect(softJoinContextFromManip(manip({ mode: "resize-end" }))).toEqual({ aoId: 1, moving: "end" });
    expect(softJoinContextFromManip(manip({ mode: "dot" }))).toEqual({ aoId: 1, moving: "both" });
  });

  test("preview per mode: move keeps duration within 0..max; resizes can't cross", () => {
    const cases: [ManipState["mode"], number][] = [
      ["move", 700],
      ["move", -500],
      ["move", 99_999],
      ["resize-start", 700],
      ["resize-end", 500],
      ["dot", 333],
    ];
    const out = cases.map(([mode, cur]) => {
      const m = manip({ mode, moved: false });
      applyManipPreview(m, clock, cur, 300, 50, 0, 0, 40, 800);
      return { mode, cur, start: m.previewStartAbs, end: m.previewEndAbs, moved: m.moved, laneMoved: m.laneMoved, spineX: m.previewSpineX };
    });
    expect(out).toMatchSnapshot();
  });

  test("a sideways drag starts past 6 px and keeps the guide at the pointer when the spine reaches the edge", () => {
    const m = manip({ moved: false });
    const move = (x: number) => applyManipPreview(m, clock, 620, x, x, 200, 0, 0, 400);
    move(206);
    expect(m).toMatchObject({ moved: false, laneMoved: false });
    move(207);
    expect(m).toMatchObject({ moved: true, laneMoved: true, previewSpineX: 207 });
    move(420);
    expect(m).toMatchObject({ pointerX: 420, pointerAbs: 620, previewSpineX: 382 });
    move(200);
    expect(m.laneMoved).toBe(true);
  });

  test("commit: soft join pulls the moving end onto a partner within 5 min, then snaps", () => {
    const partner = { id: 2, start: 662, end: 720, colour: "#2", lane: 0 };
    const self = { id: 1, start: 600, end: 660, colour: "#1", lane: 0 };
    const joined = { span: { startAbs: 600, endAbs: 660 }, partnerId: 2 };
    expect(applySoftJoinSnap(manip({ mode: "resize-end", previewEndAbs: 660 }), 0, [self, partner], 5)).toEqual(joined);
    expect(applySoftJoinSnap(manip({ mode: "move", previewStartAbs: 603, previewEndAbs: 663 }), 0, [{ ...self, start: 603, end: 663 }, partner], 5)).toEqual(joined);
    expect(applySoftJoinSnap(manip({ mode: "resize-start", previewStartAbs: 707, previewEndAbs: 660 }), 0, [self], 5)).toEqual({
      span: { startAbs: 660, endAbs: 705 },
      partnerId: null,
    });
    expect(applySoftJoinSnap(manip({ mode: "resize-end" }), 0, [self], 5).partnerId).toBeNull();
    expect(applySoftJoinSnap(manip({ moved: false }), 0, [self, partner], 5).partnerId).toBeNull();
  });

  test("on a later day, the aimed column and slot pick the partner before the time rounds", () => {
    const day = 1440;
    const m = manip({ mode: "resize-end", previewStartAbs: day + 600, previewEndAbs: day + 660 });
    const self = { id: 1, start: 600, end: 660, colour: "#1", lane: 0 };
    const left = { id: 2, start: 663, end: 720, colour: "#2", lane: 1, startSlot: -1 };
    const right = { ...left, id: 3, startSlot: 1 };
    const spans = [self, left, right];
    const aim = { start: 0, end: 1 };
    const drop = (slot: number) => applySoftJoinSnap(m, day, spans, 5, softJoinContextFromManip(m, aim, slot));
    const span = { startAbs: day + 600, endAbs: day + 665 };
    expect(drop(-1)).toEqual({ span, partnerId: 2 });
    expect(drop(1)).toEqual({ span, partnerId: 3 });
    expect(applySoftJoinSnap(m, day, spans, 5)).toEqual({ span: { startAbs: day + 600, endAbs: day + 660 }, partnerId: null });
  });

  test("commit at the fine unit (T60): 1-minute snap; the soft join still pulls within 5 min", () => {
    const self = { id: 1, start: 612.3, end: 672.3, colour: "#1", lane: 0 };
    const partner = { id: 2, start: 676, end: 720, colour: "#2", lane: 0 };
    expect(applySoftJoinSnap(manip({ previewStartAbs: 612.3, previewEndAbs: 672.3 }), 0, [self], 1).span).toEqual({ startAbs: 612, endAbs: 672 });
    expect(applySoftJoinSnap(manip({ mode: "resize-start", previewStartAbs: 707.4, previewEndAbs: 660 }), 0, [self], 1).span).toEqual({ startAbs: 660, endAbs: 707 });
    expect(applySoftJoinSnap(manip({ mode: "resize-end", previewEndAbs: 672.3 }), 0, [self, partner], 1)).toEqual({
      span: { startAbs: 600, endAbs: 676 },
      partnerId: 2,
    });
  });

  // V3.3 T43 Step 0: the branches the cases above don't reach, pinned before the refactor.
  test("T43 gap cases: commit", () => {
    const self = { id: 1, start: 600, end: 660, colour: "#1", lane: 0 };
    const before = { id: 2, start: 540, end: 597, colour: "#2", lane: 0 };
    const after = { id: 3, start: 663, end: 720, colour: "#3", lane: 0 };
    const out = {
      // Not moved yet: no soft join, only the snap (5 minutes here).
      notMoved: applySoftJoinSnap(manip({ moved: false, previewStartAbs: 603, previewEndAbs: 663 }), 0, [self, before], 5).span,
      // Move pulled by its start onto the previous Line's end.
      moveByStart: applySoftJoinSnap(manip({ mode: "move", previewStartAbs: 600, previewEndAbs: 660 }), 0, [self, before], 5).span,
      // A Dot on a Line's end (a Dot's join window is exact) is set onto it.
      dot: applySoftJoinSnap(manip({ id: 4, mode: "dot", previewStartAbs: 597.004, previewEndAbs: 597.004 }), 0, [{ id: 4, start: 597.004, end: 597.004, colour: "#4", lane: 0 }, before], 5).span,
      // Resize-start whose pulled start passes the (stale) preview end.
      startPastEnd: applySoftJoinSnap(manip({ mode: "resize-start", previewStartAbs: 600, previewEndAbs: 590 }), 0, [self, before], 5).span,
      // Resize-end whose pulled end falls before the (stale) preview start.
      endBeforeStart: applySoftJoinSnap(manip({ mode: "resize-end", previewStartAbs: 670, previewEndAbs: 660 }), 0, [self, after], 5).span,
    };
    expect(out).toMatchSnapshot();
  });

  test("T43 gap case: resize-start pulled onto the previous end, still before its own end", () => {
    const self = { id: 1, start: 600, end: 660, colour: "#1", lane: 0 };
    const before = { id: 2, start: 540, end: 597, colour: "#2", lane: 0 };
    expect(applySoftJoinSnap(manip({ mode: "resize-start", previewStartAbs: 600, previewEndAbs: 660 }), 0, [self, before], 5)).toEqual({
      span: { startAbs: 595, endAbs: 660 },
      partnerId: 2,
    });
  });

  test("T43 gap cases: a pointer inside the drag threshold doesn't mark the manip moved", () => {
    for (const mode of ["move", "dot"] as const) {
      const m = manip({ mode, moved: false });
      applyManipPreview(m, clock, 620, 300, 2, 0, 0, 2, 800);
      expect({ moved: m.moved, laneMoved: m.laneMoved }).toEqual({ moved: false, laneMoved: false });
    }
  });
});

describe("stations as shown (V3.4 T65)", () => {
  // One row in column 0 from 300 to 420; the band maps a minute to its own Y.
  const en = { id: 1, startAbs: 300, endAbs: 420, turnMin: null, startCol: 0, endCol: 0, startSlot: 0, endSlot: 0, seg: { isDot: false } };
  const band = { dayStartAbs: 0, yAt: (m: number) => m };
  const stationsAt = (shown: { startX: number; endX: number } | null) =>
    stationsOf(en as never, 0, shown);

  test("each station keeps its own X, also when both share a column", () => {
    const st = stationsAt({ startX: 50, endX: 70 });
    expect([st.xOf(0), st.xOf(0, true)]).toEqual([50, 70]);
  });

  test("a Line is turned by where its stations are shown, not only by their columns", () => {
    expect(railOf(band as never, en as never, stationsAt(null))).toBeUndefined();
    expect(railOf(band as never, en as never, stationsAt({ startX: 50, endX: 50.2 }))).toBeUndefined();
    const rail = railOf(band as never, en as never, stationsAt({ startX: 50, endX: 90 }));
    expect([rail?.[0], rail?.[(rail?.length ?? 0) - 1]]).toEqual([{ x: 50, y: 300 }, { x: 90, y: 420 }]);
  });

  test("the bend sits where the motion core shows it (V3.4 T66 Q8), else at the row's own", () => {
    /** The Y where the path crosses its middle X (the bend's centre). */
    const midY = (r: { x: number; y: number }[] | undefined) => {
      const pts = r ?? [];
      const i = pts.findIndex((p, k) => k > 0 && p.x >= 70);
      const [a, b] = [pts[i - 1], pts[i]];
      return a.y + ((b.y - a.y) * (70 - a.x)) / (b.x - a.x);
    };
    const own = railOf(band as never, en as never, stationsAt({ startX: 50, endX: 90 }));
    const shown = railOf(band as never, en as never, stationsOf(en as never, 0, { startX: 50, endX: 90, bendMin: 20 }));
    expect(midY(own)).toBeCloseTo(360, 0); // the middle of 300–420
    expect(midY(shown)).toBeCloseTo(320, 0);
  });
});
