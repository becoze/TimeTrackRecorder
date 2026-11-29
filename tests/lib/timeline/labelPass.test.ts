// Labels on the canvas (V3.4 T69): the duration, stacking, two rows, and a label opening.
import { beforeAll, describe, expect, test } from "vitest";
import { durationText, labelHeight, paintLabel, stackLabels, twoRows, type LabelPaint } from "../../../src/lib/timeline/canvasKit/labelPass";
import { recordingCtx, stubTokens } from "../../support/canvas";

beforeAll(() => stubTokens());

describe("durationText (Q55)", () => {
  test("hours and minutes, zero parts left out", () => {
    expect([durationText(90), durationText(45), durationText(120), durationText(0), durationText(59.6)]).toEqual([
      "1 Hr. 30 Min.",
      "45 Min.",
      "2 Hr.",
      "0 Min.",
      "1 Hr.",
    ]);
  });
});

describe("stackLabels (Q50)", () => {
  const slot = (id: number, col: number, start: number, slot: number, y: number, rows = 2) => ({ id, col, start, slot, y, rows });

  test("in one column, in start order, left slot first: an overlapping label sits 4px below the one above", () => {
    const placed = stackLabels([slot(2, 0, 600, 1, 100), slot(1, 0, 600, 0, 100), slot(3, 0, 700, 0, 400)]);
    expect(placed.get(1)).toEqual({ y: 100, stacked: false });
    expect(placed.get(2)).toEqual({ y: 100 - 8 + labelHeight(2) + 4 + 8, stacked: true });
    expect(placed.get(3)).toEqual({ y: 400, stacked: false });
  });

  test("labels in other columns never stack", () => {
    expect(stackLabels([slot(1, 0, 600, 0, 100), slot(2, 1, 600, 0, 100)]).get(2)).toEqual({ y: 100, stacked: false });
  });
});

describe("twoRows (Q56)", () => {
  const measure = (text: string) => text.length * 6;
  test("as many words as fit on the first row, the rest on the second; null when two rows don't hold it", () => {
    expect(twoRows("Admin and expenses", 60, measure)).toEqual(["Admin and", "expenses"]);
    expect(twoRows("Writing chapter 3", 30, measure)).toBeNull();
    expect(twoRows("Unbreakable", 60, measure)).toBeNull();
  });
});

describe("paintLabel (Q51, Q56, Q58)", () => {
  const base: LabelPaint = {
    x: 100,
    y: 50,
    room: 200,
    rows: [{ text: "Deep work", bold: true }, { text: "08:00 – 12:00", bold: false }],
    full: [{ text: "Deep work", bold: true }, { text: "08:00 – 12:00", bold: false }, { text: "4 Hr.", bold: false }],
    open: 0,
    dot: null,
    colours: { text: "#ink", muted: "#grey" },
  };
  const texts = (log: string[]) => log.filter((l) => l.startsWith("fillText(")).map((l) => l.slice(9, -1));

  test("closed: its rows; a stacked label has its Line's colour dot first", () => {
    const { ctx, log } = recordingCtx();
    paintLabel(ctx, { ...base, dot: "#4670F6" });
    expect(log).toContain("fillStyle=#4670F6");
    expect(texts(log)).toEqual(["Deep work,110,50", "08:00 – 12:00,110,64"]);
  });

  test("closed and too narrow: cut with an ellipsis", () => {
    const { ctx, log } = recordingCtx();
    paintLabel(ctx, { ...base, room: 40 });
    expect(texts(log)[0]).toMatch(/…,100,50$/);
  });

  test("open: every row whole, the duration included, over a Paper halo", () => {
    const { ctx, log } = recordingCtx();
    paintLabel(ctx, { ...base, room: 40, open: 1 });
    expect(texts(log)).toEqual(["Deep work,100,50", "08:00 – 12:00,100,64", "4 Hr.,100,78"]);
    expect(log.filter((l) => l.startsWith("strokeText("))).toHaveLength(3);
  });

  test("opening a label shown whole: its rows stay at full ink, only the duration fades in, no halo over any text (T69 check)", () => {
    const { ctx, log } = recordingCtx();
    paintLabel(ctx, { ...base, open: 0.5 });
    const fills = log.flatMap((l, i) => (l.startsWith("fillText(") ? [{ l, alpha: [...log.slice(0, i)].reverse().find((x) => x.startsWith("globalAlpha=")) }] : []));
    expect(fills.map((f) => [f.l, f.alpha])).toEqual([
      ["fillText(Deep work,100,50)", "globalAlpha=1"],
      ["fillText(08:00 – 12:00,100,64)", "globalAlpha=1"],
      ["fillText(4 Hr.,100,78)", "globalAlpha=0.5"],
    ]);
    const lastHalo = log.map((l) => l.startsWith("strokeText(")).lastIndexOf(true);
    expect(lastHalo).toBeLessThan(log.findIndex((l) => l.startsWith("fillText(")));
  });

  test("opening a cut label: the cut row fades out as the whole one fades in", () => {
    const { ctx, log } = recordingCtx();
    paintLabel(ctx, { ...base, room: 40, open: 0.25 });
    const fills = log.filter((l) => l.startsWith("fillText("));
    expect(fills[0]).toMatch(/…,100,50\)$/);
    expect(fills).toContain("fillText(Deep work,100,50)");
  });
});
