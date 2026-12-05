// How a station moves (V3.4 T65): where a dropped station lands, the part it holds, the bend.
import { describe, expect, test } from "vitest";
import {
  heldPatches,
  junctionHint,
  bendAbs,
  isStraight,
  placeStation,
  stationFields,
  stationOfZone,
  stationPart,
  type StationSpan,
} from "../../src/lib/timeline/stationMoves";

const straight: StationSpan = { startAbs: 600, endAbs: 720, startCol: 0, endCol: 0, startSlot: 0, endSlot: 0, turnMin: null };
const turned: StationSpan = { startAbs: 600, endAbs: 720, startCol: 0, endCol: 2, startSlot: 0, endSlot: 0, turnMin: 30 };

describe("stationOfZone (Q2)", () => {
  test("a ring selects its own station, a body the end, a Dot itself", () => {
    expect(stationOfZone("endpoint-start", false)).toBe("start");
    expect(stationOfZone("expand-start", false)).toBe("start");
    expect(stationOfZone("endpoint-end", false)).toBe("end");
    expect(stationOfZone("body", false)).toBe("end");
    expect(stationOfZone("dot", false)).toBe("dot");
    expect(stationOfZone("endpoint-start", true)).toBe("dot");
  });
});

describe("placeStation (Q4, Q6, Q7)", () => {
  test("a straight Line turning gets its bend in the middle", () => {
    expect(placeStation(straight, "start", 590, 2)).toEqual({ startAbs: 590, endAbs: 720, startCol: 2, endCol: 0, startSlot: 0, endSlot: 0, turnMin: null });
  });

  test("a station back in the other's column straightens the Line and clears the bend", () => {
    expect(placeStation(turned, "end", 730, 0)).toEqual({ startAbs: 600, endAbs: 730, startCol: 0, endCol: 0, startSlot: 0, endSlot: 0, turnMin: null });
  });

  test("a turned Line keeps a stored bend where it was on the clock", () => {
    // The bend sits at 630; the start moves 10 minutes earlier, so it is 40 minutes after the start.
    expect(placeStation(turned, "start", 590, 0).turnMin).toBe(40);
    // The end moving keeps it 30 minutes after the start.
    expect(placeStation(turned, "end", 700, 2).turnMin).toBe(30);
  });

  test("the bend stays inside the Line, and a station never crosses the other", () => {
    expect(placeStation(turned, "start", 650, 0)).toEqual({ startAbs: 650, endAbs: 720, startCol: 0, endCol: 2, startSlot: 0, endSlot: 0, turnMin: 0 });
    expect(placeStation(turned, "end", 620, 2)).toEqual({ startAbs: 600, endAbs: 620, startCol: 0, endCol: 2, startSlot: 0, endSlot: 0, turnMin: 20 });
    expect(placeStation(turned, "start", 800, 0).startAbs).toBe(720);
    expect(placeStation(turned, "end", 500, 2).endAbs).toBe(600);
  });

  test("a turned Line with its bend in the middle keeps it in the middle", () => {
    expect(placeStation({ ...turned, turnMin: null }, "start", 590, 0).turnMin).toBeNull();
  });
});

describe("stationPart and bendAbs (Q4)", () => {
  test("a straight Line holds its whole span; a turned one splits at its bend", () => {
    expect(stationPart(straight, "start")).toEqual({ start: 600, end: 720 });
    expect(stationPart(turned, "start")).toEqual({ start: 600, end: 630 });
    expect(stationPart(turned, "end")).toEqual({ start: 630, end: 720 });
    expect(bendAbs({ ...turned, turnMin: null })).toBe(660);
    expect(bendAbs({ ...turned, turnMin: 500 })).toBe(720);
  });
});

describe("slots (V3.4 T69)", () => {
  test("a station moved to another slot turns the Line, bend in the middle; back in one slot, straight", () => {
    expect(isStraight(straight)).toBe(true);
    const sided = placeStation(straight, "end", 720, 0, 1);
    expect(sided).toMatchObject({ startSlot: 0, endSlot: 1, turnMin: null });
    expect(isStraight(sided)).toBe(false);
    expect(stationPart(sided, "end")).toEqual({ start: 660, end: 720 });
    expect(placeStation({ ...sided, turnMin: 30 }, "end", 720, 0, 0)).toMatchObject({ endSlot: 0, turnMin: null });
  });

  test("a station moved without a slot keeps its own", () => {
    expect(placeStation({ ...straight, startSlot: -1, endSlot: -1 }, "start", 610, 0)).toMatchObject({ startSlot: -1, endSlot: -1 });
  });
});

describe("stationFields", () => {
  test("a drop's columns and bend as row fields; absent ones stay out", () => {
    expect(stationFields({})).toEqual({});
    expect(stationFields({ columns: { startCol: 1, endCol: 2, startSlot: -1, endSlot: 0 }, turnMin: null })).toEqual({ start_col: 1, end_col: 2, start_slot: -1, end_slot: 0, turn_min: null });
    expect(stationFields({ turnMin: 15 })).toEqual({ turn_min: 15 });
  });
});

describe("heldPatches and junctionHint (V3.4 T65, T66)", () => {
  test("each moved row: its span in the canvas's form, then its columns, slots and bend; a junction step named by its owner", () => {
    const after = { startAbs: 600, endAbs: 660, startCol: 2, endCol: 2, startSlot: 0, endSlot: 0, turnMin: null };
    expect(heldPatches([{ id: 7, after }], (id, s) => ({ offset_min: s.startAbs + id }))).toEqual([
      { id: 7, patch: { offset_min: 607, start_col: 2, end_col: 2, start_slot: 0, end_slot: 0, turn_min: null } },
    ]);
    expect(junctionHint({ id: 3, station: "end" })).toEqual({ verb: "junction", ownerId: 3, station: "end" });
  });
});
