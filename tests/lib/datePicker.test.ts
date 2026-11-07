// The date picker's rules (V3.4 T53): ISO in, DD/MM/YYYY shown, the draft, confirm / cancel,
// typing, keys, and the six-week calendar with its range, draft and today marks.
import { describe, expect, test } from "vitest";
import {
  addMonths,
  boxShift,
  closeDate,
  daysIn,
  keyDate,
  monthGrid,
  monthLabel,
  moveDraft,
  openDate,
  pageView,
  partText,
  restDate,
  shouldAdvanceDate,
  spokenDate,
  stepDatePart,
  toDmy,
  todayIso,
  typeDatePart,
  validIso,
} from "../../src/lib/time/datePicker";

const TODAY = "2026-11-07";

describe("the value", () => {
  test("is shown as DD/MM/YYYY", () => {
    expect(toDmy("2026-11-07")).toBe("07/11/2026");
  });

  test("only a real date is read; anything else opens at today", () => {
    expect(validIso("2028-02-29")).toBe("2028-02-29");
    expect(validIso("2026-02-29")).toBeNull();
    expect(validIso("2026-13-01")).toBeNull();
    expect(validIso("07/11/2026")).toBeNull();
    expect(validIso(null)).toBeNull();
    expect(restDate(null, TODAY).draft).toBe(TODAY);
  });

  test("today is the local date", () => {
    expect(todayIso(new Date(2026, 10, 7, 23, 59))).toBe("2026-11-07");
  });

  test("months move with the day clamped", () => {
    expect(addMonths("2026-01-31", 1)).toBe("2026-02-28");
    expect(addMonths("2026-03-31", -1)).toBe("2026-02-28");
    expect(addMonths("2026-12-15", 1)).toBe("2027-01-15");
    expect(daysIn(2028, 2)).toBe(29);
  });
});

describe("open and close", () => {
  test("opening keeps the value as the draft, shows its month and types in the day unless told", () => {
    expect(openDate("2026-03-14", TODAY)).toEqual({
      mode: "open",
      draft: "2026-03-14",
      opened: "2026-03-14",
      field: "day",
      view: "2026-03-01",
    });
    expect(openDate("2026-03-14", TODAY, "year").field).toBe("year");
  });

  test("confirm hands back a changed draft once; unchanged or cancelled writes nothing", () => {
    const s = moveDraft(openDate("2026-03-14", TODAY), "2026-03-20");
    expect(closeDate(s, "confirm", "2026-03-14", TODAY)).toEqual({ state: restDate("2026-03-20", TODAY), emit: "2026-03-20" });
    expect(closeDate(s, "cancel", "2026-03-14", TODAY)).toEqual({ state: restDate("2026-03-14", TODAY) });
    expect(closeDate(openDate("2026-03-14", TODAY), "confirm", "2026-03-14", TODAY).emit).toBeUndefined();
  });

  test("an empty picker closed still at today stays empty; moved, it takes the date", () => {
    const s = openDate(null, TODAY);
    expect(closeDate(s, "confirm", null, TODAY).emit).toBeUndefined();
    expect(closeDate(moveDraft(s, "2026-11-09"), "confirm", null, TODAY).emit).toBe("2026-11-09");
  });

  test("a day click moves the draft and its month; ‹ › move only the view", () => {
    const s = openDate("2026-03-14", TODAY);
    expect(moveDraft(s, "2026-04-02")).toMatchObject({ draft: "2026-04-02", view: "2026-04-01" });
    expect(pageView(s, -1)).toMatchObject({ draft: "2026-03-14", view: "2026-02-01" });
  });
});

describe("where the open box goes", () => {
  const area = { top: 0, bottom: 800 };

  test("with room it grows down from the field", () => {
    expect(boxShift({ top: 100 }, area, 288)).toBe(0);
  });

  test("near the bottom it moves up, just enough", () => {
    expect(boxShift({ top: 600 }, area, 288)).toBe(-88);
  });

  test("it never moves past the area's top", () => {
    expect(boxShift({ top: 20 }, { top: 0, bottom: 200 }, 288)).toBe(-20);
  });
});

describe("calendar keys", () => {
  test("arrows move a day or a week, across months", () => {
    expect(keyDate("2026-11-30", "ArrowRight")).toBe("2026-12-01");
    expect(keyDate("2026-11-01", "ArrowLeft")).toBe("2026-10-31");
    expect(keyDate("2026-11-03", "ArrowUp")).toBe("2026-10-27");
    expect(keyDate("2026-11-28", "ArrowDown")).toBe("2026-12-05");
  });

  test("Page keys move a month, Home and End the week's Monday and Sunday", () => {
    expect(keyDate("2026-03-31", "PageUp")).toBe("2026-02-28");
    expect(keyDate("2026-11-07", "PageDown")).toBe("2026-12-07");
    expect(keyDate("2026-11-07", "Home")).toBe("2026-11-02");
    expect(keyDate("2026-11-07", "End")).toBe("2026-11-08");
    expect(keyDate("2026-11-07", "Enter")).toBeNull();
  });
});

describe("typing", () => {
  test("a part sets the draft; digits only, at most its length", () => {
    expect(typeDatePart("2026-11-07", "1a5", "day")).toEqual({ text: "15", draft: "2026-11-15", over: false });
    expect(typeDatePart("2026-11-07", "03", "month")).toEqual({ text: "03", draft: "2026-03-07", over: false });
    expect(typeDatePart("2026-11-07", "2031", "year")).toEqual({ text: "2031", draft: "2031-11-07", over: false });
  });

  test("a day past its month's last clamps, for the shake; a month over 12 too", () => {
    expect(typeDatePart("2026-02-10", "31", "day")).toEqual({ text: "28", draft: "2026-02-28", over: true });
    expect(typeDatePart("2026-02-10", "13", "month")).toEqual({ text: "12", draft: "2026-12-10", over: true });
  });

  test("an empty or zero part leaves the draft until it reads", () => {
    expect(typeDatePart("2026-11-07", "", "day")).toEqual({ text: "", draft: "2026-11-07", over: false });
    expect(typeDatePart("2026-11-07", "0", "month")).toEqual({ text: "0", draft: "2026-11-07", over: false });
  });

  test("a month change clamps the day silently", () => {
    expect(typeDatePart("2026-03-31", "2", "month")).toEqual({ text: "2", draft: "2026-02-28", over: false });
  });

  test("day and month move on after two digits, or one no second digit can follow", () => {
    expect(shouldAdvanceDate("3", "day")).toBe(false);
    expect(shouldAdvanceDate("4", "day")).toBe(true);
    expect(shouldAdvanceDate("1", "month")).toBe(false);
    expect(shouldAdvanceDate("2", "month")).toBe(true);
    expect(shouldAdvanceDate("07", "day")).toBe(true);
    expect(shouldAdvanceDate("2026", "year")).toBe(false);
  });

  test("arrows step a part: the day wraps in its month, the month wraps, the year clamps the day", () => {
    expect(stepDatePart("2026-02-28", "day", 1)).toBe("2026-02-01");
    expect(stepDatePart("2026-03-01", "day", -1)).toBe("2026-03-31");
    expect(stepDatePart("2026-12-15", "month", 1)).toBe("2026-01-15");
    expect(stepDatePart("2026-01-31", "month", 1)).toBe("2026-02-28");
    expect(stepDatePart("2028-02-29", "year", 1)).toBe("2029-02-28");
  });

  test("each part shows padded", () => {
    expect(["day", "month", "year"].map((f) => partText("2026-03-07", f as "day"))).toEqual(["07", "03", "2026"]);
  });
});

describe("the calendar", () => {
  test("is always six Monday-first weeks, days outside the month blank", () => {
    const grid = monthGrid("2026-11-01", "2026-11-14", TODAY);
    expect(grid).toHaveLength(6);
    expect(grid[0].map((c) => c.day)).toEqual([null, null, null, null, null, null, 1]);
    expect(grid[5].map((c) => c.day)).toEqual([30, null, null, null, null, null, null]);
    expect(monthGrid("2027-02-01", "2027-02-01", TODAY)).toHaveLength(6);
  });

  test("marks the draft as an end and today on its own day", () => {
    const cells = monthGrid("2026-11-01", "2026-11-14", TODAY).flat();
    expect(cells.filter((c) => c.end).map((c) => c.iso)).toEqual(["2026-11-14"]);
    expect(cells.filter((c) => c.today).map((c) => c.iso)).toEqual([TODAY]);
    expect(monthGrid("2026-12-01", "2026-12-14", TODAY).flat().some((c) => c.today)).toBe(false);
  });

  test("with the other side, shades the days between, whichever side is later", () => {
    const grid = monthGrid("2026-11-01", "2026-11-12", TODAY, "2026-11-04");
    const cell = (d: number) => grid.flat().find((c) => c.day === d)!;
    expect([cell(4).end, cell(12).end, cell(8).mid, cell(3).mid]).toEqual([true, true, true, false]);
    expect([cell(4).tailR, cell(12).tailL]).toEqual([true, true]);
    expect([cell(9).capL, cell(8).capR]).toEqual([true, true]);
  });

  test("a range running past the month caps its shading at the week's edge", () => {
    const cell = monthGrid("2026-11-01", "2026-11-28", TODAY, "2026-12-03").flat().find((c) => c.day === 29)!;
    expect([cell.mid, cell.capR]).toEqual([true, true]);
  });

  test("days and months are named for screen readers", () => {
    expect(spokenDate("2026-11-07")).toBe("Saturday, 7 November 2026");
    expect(monthLabel("2026-11-01")).toBe("November 2026");
  });
});
