// What the editor's Template field writes (V3.4 T56): a template's fields or Blank, never the note,
// and the colour Create would give.
import { describe, expect, test } from "vitest";
import { COLOUR_CYCLE } from "../../src/lib/timeline/colourCycle";
import { blankPatch, newColour, templatePatch } from "../../src/lib/timeline/templateApply";

describe("a template pick", () => {
  const tpl = { topic: "Walk", colour: "#A0CE62", category_ids: [3, 9, 4], note: "Bring water" };

  test("writes the topic, the colour and the tags still alive, in order", () => {
    expect(templatePatch(tpl, new Set([3, 4]))).toEqual({
      topic: "Walk",
      colour: "#A0CE62",
      category_ids: [3, 4],
    });
  });

  test("never writes the note", () => {
    expect(templatePatch(tpl, new Set([3]))).not.toHaveProperty("note");
  });
});

describe("Blank", () => {
  test("is untitled, the given colour, no tags, and leaves the note alone", () => {
    const patch = blankPatch("#768BFD");
    expect(patch).toEqual({ topic: "untitled", colour: "#768BFD", category_ids: [] });
    expect(patch).not.toHaveProperty("note");
  });
});

describe("the colour Create would give", () => {
  test("the one after the newest activity's colour", () => {
    const rows = [
      { id: 4, colour: COLOUR_CYCLE[5] },
      { id: 9, colour: COLOUR_CYCLE[2] },
      { id: 7, colour: COLOUR_CYCLE[8] },
    ];
    expect(newColour(rows)).toBe(COLOUR_CYCLE[3]);
  });

  test("skips activities with no colour, as the database read does", () => {
    const rows = [
      { id: 4, colour: COLOUR_CYCLE[5] },
      { id: 9, colour: null },
    ];
    expect(newColour(rows)).toBe(COLOUR_CYCLE[6]);
  });

  test("wraps round the cycle, and starts it with no activities", () => {
    expect(newColour([{ id: 1, colour: COLOUR_CYCLE[COLOUR_CYCLE.length - 1] }])).toBe(COLOUR_CYCLE[0]);
    expect(newColour([])).toBe(COLOUR_CYCLE[0]);
  });
});
