// The list picker's rules (V3.4 T56): rows on show, opening and moving keys, keeping a row in view,
// and type-ahead.
import { describe, expect, test } from "vitest";
import {
  isTypeKey,
  keepInView,
  openIndex,
  stepIndex,
  TYPE_AHEAD_IDLE,
  TYPE_AHEAD_RESET_MS,
  typeAhead,
  visibleRows,
} from "../../src/lib/input/listPicker";

describe("rows on show", () => {
  test("every row up to six, then six", () => {
    expect(visibleRows(0)).toBe(0);
    expect(visibleRows(2)).toBe(2);
    expect(visibleRows(6)).toBe(6);
    expect(visibleRows(40)).toBe(6);
  });
});

describe("opening keys", () => {
  test("↓, Enter and Space open on the first row; ↑ on the last", () => {
    expect(openIndex("ArrowDown", 4)).toBe(0);
    expect(openIndex("Enter", 4)).toBe(0);
    expect(openIndex(" ", 4)).toBe(0);
    expect(openIndex("ArrowUp", 4)).toBe(3);
  });

  test("other keys, or an empty list, open nothing", () => {
    expect(openIndex("a", 4)).toBeNull();
    expect(openIndex("Tab", 4)).toBeNull();
    expect(openIndex("ArrowDown", 0)).toBeNull();
  });
});

describe("moving keys", () => {
  test("↑ / ↓ move one row and stop at the ends", () => {
    expect(stepIndex(1, "ArrowDown", 4)).toBe(2);
    expect(stepIndex(3, "ArrowDown", 4)).toBe(3);
    expect(stepIndex(1, "ArrowUp", 4)).toBe(0);
    expect(stepIndex(0, "ArrowUp", 4)).toBe(0);
  });

  test("with nothing highlighted, ↓ goes to the first row and ↑ to the last", () => {
    expect(stepIndex(-1, "ArrowDown", 4)).toBe(0);
    expect(stepIndex(-1, "ArrowUp", 4)).toBe(3);
  });

  test("Home and End jump to the ends; other keys move nothing", () => {
    expect(stepIndex(2, "Home", 4)).toBe(0);
    expect(stepIndex(0, "End", 4)).toBe(3);
    expect(stepIndex(2, "a", 4)).toBeNull();
    expect(stepIndex(-1, "ArrowDown", 0)).toBeNull();
  });
});

describe("keeping a row in view", () => {
  test("a row already in view leaves the scroll alone", () => {
    expect(keepInView(2, 0, 6)).toBe(0);
  });

  test("a row below the view scrolls just enough to show it at the bottom", () => {
    expect(keepInView(6, 0, 6)).toBe(32);
    expect(keepInView(9, 32, 6)).toBe(128);
  });

  test("a row above the view scrolls it to the top", () => {
    expect(keepInView(1, 96, 6)).toBe(32);
  });

  test("no row leaves the scroll alone", () => {
    expect(keepInView(-1, 64, 6)).toBe(64);
  });
});

describe("type-ahead", () => {
  const labels = ["Code review", "Walk", "Work", "weekend", "Reading"];

  test("a letter finds the first label starting with it, any case", () => {
    expect(typeAhead(TYPE_AHEAD_IDLE, "w", 1000, labels, -1).index).toBe(1);
    expect(typeAhead(TYPE_AHEAD_IDLE, "R", 1000, labels, -1).index).toBe(4);
  });

  test("letters typed quickly build a word", () => {
    const first = typeAhead(TYPE_AHEAD_IDLE, "w", 1000, labels, -1);
    const second = typeAhead(first.state, "o", 1200, labels, first.index ?? -1);
    expect(second.state.text).toBe("wo");
    expect(second.index).toBe(2);
  });

  test("the same letter again cycles through the matches, wrapping round", () => {
    let s = typeAhead(TYPE_AHEAD_IDLE, "w", 1000, labels, -1);
    expect(s.index).toBe(1);
    s = typeAhead(s.state, "w", 1100, labels, 1);
    expect(s.index).toBe(2);
    s = typeAhead(s.state, "w", 1200, labels, 2);
    expect(s.index).toBe(3);
    s = typeAhead(s.state, "w", 1300, labels, 3);
    expect(s.index).toBe(1);
  });

  test("after the pause, typing starts again, looking past the highlighted row", () => {
    const first = typeAhead(TYPE_AHEAD_IDLE, "w", 1000, labels, -1);
    const later = typeAhead(first.state, "o", 1000 + TYPE_AHEAD_RESET_MS + 1, labels, 1);
    expect(later.state.text).toBe("o");
    expect(later.index).toBeNull();
  });

  test("no match leaves the highlight (null)", () => {
    expect(typeAhead(TYPE_AHEAD_IDLE, "z", 1000, labels, 2).index).toBeNull();
  });

  test("a leading space types nothing; a space inside a word does", () => {
    const space = typeAhead(TYPE_AHEAD_IDLE, " ", 1000, labels, 0);
    expect(space.state).toEqual(TYPE_AHEAD_IDLE);
    expect(space.index).toBeNull();
    let s = typeAhead(TYPE_AHEAD_IDLE, "c", 1000, labels, -1);
    s = typeAhead(s.state, "o", 1100, labels, 0);
    s = typeAhead(s.state, "d", 1200, labels, 0);
    s = typeAhead(s.state, "e", 1300, labels, 0);
    s = typeAhead(s.state, " ", 1400, labels, 0);
    s = typeAhead(s.state, "r", 1500, labels, 0);
    expect(s.state.text).toBe("code r");
    expect(s.index).toBe(0);
  });

  test("only plain one-character keys type", () => {
    const plain = { ctrlKey: false, altKey: false, metaKey: false };
    expect(isTypeKey({ key: "w", ...plain })).toBe(true);
    expect(isTypeKey({ key: "ArrowDown", ...plain })).toBe(false);
    expect(isTypeKey({ key: "w", ...plain, ctrlKey: true })).toBe(false);
  });
});
