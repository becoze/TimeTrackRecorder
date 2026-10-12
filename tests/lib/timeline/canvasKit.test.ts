// Characterization: pins today's behaviour (V3.3 T31). Pure canvasKit parts shared by both canvases.
import { describe, expect, test } from "vitest";
import { snapAbsMinutes } from "../../../src/lib/timeline/canvasKit/clock";
import { clampGhostSpineX, laneOriginX, laneSpineX } from "../../../src/lib/timeline/canvasKit/laneGeometry";
import { finishDrawSpan, manipModeFromZone } from "../../../src/lib/timeline/canvasKit/finishSpan";
import { hitTestSpans } from "../../../src/lib/timeline/canvasKit/hitTest";
import { applyOverlapLaneSwap, resolveLaneSnap } from "../../../src/lib/timeline/canvasKit/laneSnap";
import { applySoftJoinSnap, softJoinContextFromManip } from "../../../src/lib/timeline/canvasKit/resolveManipCommit";
import { applyManipPreview } from "../../../src/lib/timeline/canvasKit/manipPreview";
import { syncLanePrefsById } from "../../../src/lib/timeline/canvasKit/lanePrefs";
import type { Clock, HitSpan, ManipState } from "../../../src/lib/timeline/canvasKit/types";

const clock: Clock = {
  absAtY: (y) => y,
  snap: (abs) => snapAbsMinutes(abs),
  clamp: (abs) => Math.max(0, Math.min(10_000, abs)),
  maxAbs: () => 10_000,
};

const manip = (patch: Partial<ManipState>): ManipState => ({
  id: 1,
  mode: "move",
  keepDoing: false,
  originStartAbs: 600,
  originEndAbs: 660,
  pointerOriginAbs: 620,
  previewStartAbs: 600,
  previewEndAbs: 660,
  originLane: 0,
  previewLane: 0,
  previewSpineX: null,
  moved: true,
  laneMoved: false,
  ...patch,
});

describe("geometry and snapping", () => {
  test("lane X positions and ghost clamp", () => {
    expect(laneOriginX(0)).toBe(96);
    expect(laneSpineX(1)).toBe(96 + 64 + 14);
    expect(clampGhostSpineX(0, 600)).toBe(110);
    expect(clampGhostSpineX(9999, 600)).toBe(582);
  });

  test("snapAbsMinutes: 5-minute grid, never negative, no day clamp", () => {
    expect([2, 3, -7, 1442.4].map((m) => snapAbsMinutes(m))).toEqual([0, 5, 0, 1440]);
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
});

describe("lane snap and swap", () => {
  test("drop X picks the nearest fitting column", () => {
    const others = [{ id: 2, start: 0, end: 120, lane: 0 }];
    expect(resolveLaneSnap(110, { id: 1, start: 30, end: 60 }, others)).toBe(0);
    expect(resolveLaneSnap(laneSpineX(3), { id: 1, start: 30, end: 60 }, others)).toBe(1);
  });

  test("overlapping peers holding the new lane get the old one", () => {
    const set: [number, number][] = [];
    applyOverlapLaneSwap({
      draggedId: 1,
      newLane: 0,
      previousLane: 1,
      spans: [
        { id: 1, start: 30, end: 60 },
        { id: 2, start: 0, end: 120 },
        { id: 3, start: 500, end: 600 },
      ],
      prefOf: () => undefined,
      packedLaneOf: new Map([
        [2, 0],
        [3, 0],
      ]),
      setPref: (id, lane) => set.push([id, lane]),
    });
    expect(set).toEqual([
      [2, 1],
      [1, 0],
    ]);
  });

  test("lane prefs by uuid → by id", () => {
    expect([...syncLanePrefsById(new Map([["u1", 2]]), [{ id: 1, uuid: "u1" }, { id: 2, uuid: "u2" }])]).toEqual([[1, 2]]);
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
      return { mode, cur, start: m.previewStartAbs, end: m.previewEndAbs, moved: m.moved, laneMoved: m.laneMoved, lane: m.previewLane, spineX: m.previewSpineX };
    });
    expect(out).toMatchSnapshot();
  });

  test("commit: soft join pulls the moving end onto a partner within 5 min, then snaps", () => {
    const partner = { id: 2, start: 662, end: 720, colour: "#2", lane: 0 };
    const self = { id: 1, start: 600, end: 660, colour: "#1", lane: 0 };
    expect(applySoftJoinSnap(manip({ mode: "resize-end", previewEndAbs: 660 }), 0, [self, partner])).toEqual({ startAbs: 600, endAbs: 660 });
    expect(applySoftJoinSnap(manip({ mode: "move", previewStartAbs: 603, previewEndAbs: 663 }), 0, [{ ...self, start: 603, end: 663 }, partner])).toEqual({
      startAbs: 600,
      endAbs: 660,
    });
    expect(applySoftJoinSnap(manip({ mode: "resize-start", previewStartAbs: 707, previewEndAbs: 660 }), 0, [self])).toEqual({
      startAbs: 660,
      endAbs: 705,
    });
  });
});
