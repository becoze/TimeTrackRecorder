import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { readFileSync } from "node:fs";
import { CLOCK_SKINS, clockRing, type ClockSkin } from "../../src/lib/review/clockSkin";
import { clockColours, paintClock } from "../../src/lib/review/paintClock";
import { arcClip, dialSegments } from "../../src/lib/review/dayDial";
import { recordingCtx, stubTokens } from "../support/canvas";

const styles = readFileSync("src/styles/tokens.css", "utf8");
const palette = clockColours({
  getPropertyValue(name: string) {
    expect(styles).toContain(name + ":");
    return name;
  },
} as CSSStyleDeclaration);

function draw(name: ClockSkin, minute: number | null, compact = false) {
  const { ctx, log } = recordingCtx();
  paintClock(ctx, name, minute, compact, palette);
  return log;
}

beforeEach(() => {
  stubTokens();
  vi.stubGlobal("Path2D", class {
    constructor(data: string) { expect(data).toMatch(/^M/); }
  });
});
afterEach(() => vi.unstubAllGlobals());

describe.each(CLOCK_SKINS)("%s clock", name => {
  test.each([true, false])("draws today and a static face on other days, compact %s", compact => {
    const midnight = draw(name, 0, compact);
    const late = draw(name, 1439, compact);
    const past = draw(name, null, compact);
    expect(midnight).not.toEqual(late);
    expect(past).not.toEqual(midnight);
    expect(past.join(" ")).not.toMatch(/23:59|00:00/);
    expect(late.join(" ")).not.toMatch(/NaN|undefined/);
    expect(late.filter(op => op === "save()")).toHaveLength(late.filter(op => op === "restore()").length);
  });

  test("simultaneous activities occupy separate tracks inside the rim", () => {
    const { outer, middle, width } = clockRing(name);
    expect(middle + width / 2).toBeCloseTo(outer);
    const rows = Array.from({ length: 4 }, (_, id) => ({
      id, topic: "Activity", kind: "line" as const, colour: null,
      start_time: "00:00", end_time: "01:00", durationMinutes: 60,
    }));
    const arcs = dialSegments(rows, name);
    expect(new Set(arcs.map(arc => arc.clip)).size).toBe(4);
    const rounded = name === "Tide" || name === "Orbit";
    expect(arcs[0].clip.includes("50.000% " + (50 - outer).toFixed(3) + "%")).toBe(!rounded);
    expect(arcs[0].clip.split(", ")).toHaveLength(rounded ? 28 : 10);
  });
});

test.each([1, 15, 60])("rounded ends stay within a %i minute time slot", span => {
  const clip = arcClip(0, span, 41, 45, true);
  const points = clip.slice("polygon(".length, -1).split(", ");
  const minutes = points.map(point => {
    const [x, y] = point.split(" ").map(parseFloat);
    return Math.atan2(x - 50, 50 - y) * 720 / Math.PI;
  });
  expect(Math.min(...minutes)).toBeCloseTo(0, 1);
  expect(Math.max(...minutes)).toBeCloseTo(span, 1);
});

test("Flip uses two split cards and four clear digits, with no hands", () => {
  const calls = draw("Flip", 1208);
  expect(calls.filter(s => s.startsWith("roundRect"))).toHaveLength(2);
  expect(calls.filter(s => s.startsWith("fillText")).map(s => s[9])).toEqual(["2", "0", "0", "8"]);
  expect(calls.some(s => s.startsWith("rotate"))).toBe(false);
  expect(draw("Flip", null).some(s => s.startsWith("fillText"))).toBe(false);
});

test("Dot Matrix lights seven rows of four five-column digits and uses type when folded", () => {
  const cells = draw("Dot Matrix", 508).filter(s => /fillStyle=--clock-(dim|amber)$/.test(s));
  expect(cells).toHaveLength(142);
  expect(cells.slice(0, 5)).toEqual(["dim", "amber", "amber", "amber", "dim"].map(c => "fillStyle=--clock-" + c));
  expect(draw("Dot Matrix", 508, true).join(" ")).toContain("fillText(08:28");
  expect(draw("Turntable", 508).join(" ")).toContain("fillText(08:28");
});
