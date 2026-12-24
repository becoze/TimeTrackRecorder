// The ghosts of an empty stretch of time (V3.4 T80 Q1 – Q7, Q17 – Q19, Q21): which stations each joins,
// in what order, and when there is none.
import { describe, expect, test } from "vitest";
import { gapGhosts, type GapGhost, type GapRow } from "../../../src/lib/timeline/gapGhosts";
import { joinedLanding, partsOf } from "../../../src/lib/timeline/lineColumns";

const hm = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const clock = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(Math.round(m % 60)).padStart(2, "0")}`;

/** A row by name: "09:00-10:00" (or one time for a Dot), its column, or [start, end] columns, and slots. */
function row(id: number, times: string, col: number | [number, number] = 0, slot: number | [number, number] = 0): GapRow {
  const [from, to = from] = times.split("-");
  const [startCol, endCol] = typeof col === "number" ? [col, col] : col;
  const [startSlot, endSlot] = typeof slot === "number" ? [slot, slot] : slot;
  return { id, startAt: `start-${id}`, endAt: `end-${id}`, span: { startAbs: hm(from), endAbs: hm(to), startCol, endCol, startSlot, endSlot, turnMin: null } };
}

/** "10:30/0 > 11:40/1" per ghost, in order; a trailing * on each gap's first. */
const read = (ghosts: GapGhost[]) => ghosts.map((g) => `${clock(g.from.abs)}/${g.from.col} > ${clock(g.to.abs)}/${g.to.col}${g.first ? " *" : ""}`);
const at = (rows: GapRow[], now = "20:00", hours = 4) => read(gapGhosts(rows, hm(now), hours * 60));

describe("the first ghost: exactly the time with nothing running (Q1)", () => {
  test("from the last end to the next start, whatever their columns", () => {
    expect(at([row(1, "09:00-10:00"), row(2, "11:00-12:00", 2)], "12:00")).toEqual(["10:00/0 > 11:00/2 *"]);
  });

  test("none while anything runs, in any column", () => {
    expect(at([row(1, "09:00-10:00"), row(2, "11:00-12:00"), row(3, "09:30-11:30", 4)], "12:00")).toEqual([]);
  });

  test("the rows in any order; touching ones leave no gap", () => {
    expect(at([row(2, "11:00-12:00"), row(1, "09:00-10:00"), row(3, "10:00-10:30")], "12:00")).toEqual(["10:30/0 > 11:00/0 *"]);
  });

  test("a Dot splits a gap in two (Q3)", () => {
    expect(at([row(1, "09:00-10:00"), row(2, "11:00", 1), row(3, "12:00-13:00")], "13:00")).toEqual(["10:00/0 > 11:00/1 *", "11:00/1 > 12:00/0 *"]);
  });

  test("each station carries its activity's saved time, its column and slot (R1)", () => {
    const [g] = gapGhosts([row(1, "09:00-10:00", 0, 1), row(2, "11:00-12:00", 2, -1)], hm("12:00"), 240);
    expect(g.from).toEqual({ id: 1, at: "end-1", abs: 600, col: 0, slot: 1 });
    expect(g.to).toEqual({ id: 2, at: "start-2", abs: 660, col: 2, slot: -1 });
  });
});

describe("the second and third: further out (Q1, Q2, Q17, Q18)", () => {
  const day = [row(1, "09:40-10:30", 0), row(2, "09:50-10:15", 1), row(3, "11:40-12:40", 1), row(4, "11:55-12:25", 0)];

  test("the smallest overlap first; three at most", () => {
    expect(at(day, "12:40")).toEqual(["10:30/0 > 11:40/1 *", "10:30/0 > 11:55/0", "10:15/1 > 11:40/1"]);
  });

  test("several at one minute: the fewest columns apart first, then the leftmost (Q2)", () => {
    const rows = [row(1, "09:00-10:00", 0), row(2, "09:00-10:00", 2), row(3, "11:00-12:00", 2), row(4, "11:00-12:00", 3)];
    expect(at(rows, "12:00")).toEqual(["10:00/2 > 11:00/2 *", "10:00/2 > 11:00/3", "10:00/0 > 11:00/2"]);
  });

  test("at least half of it empty time", () => {
    const rows = [row(1, "08:00-10:00", 0), row(2, "08:00-09:30", 1), row(3, "08:00-09:29", 2), row(4, "10:30-12:00", 0)];
    expect(at(rows, "12:00")).toEqual(["10:00/0 > 10:30/0 *", "09:30/1 > 10:30/0"]); // 30 of 60 minutes, not 30 of 61
  });

  test("its whole length within the limit", () => {
    expect(at([row(1, "09:00-10:00", 0), row(2, "09:00-09:50", 1), row(3, "10:55-12:00", 0)], "12:00", 1)).toEqual(["10:00/0 > 10:55/0 *"]);
  });

  test("never across another gap", () => {
    const rows = [row(1, "08:00-10:00", 1), row(2, "10:20-10:30", 0), row(3, "10:50-12:00", 1)];
    expect(at(rows, "12:00")).toEqual(["10:00/1 > 10:20/0 *", "10:30/0 > 10:50/1 *"]);
  });

  test("none along another activity in its column, in any slot; turning into it later is fine (Q18)", () => {
    const along = [row(1, "09:00-10:00", 0), row(2, "09:00-09:40", 1), row(3, "09:40-09:55", 1, 1), row(4, "11:00-12:00", 0)];
    expect(at(along, "12:00")).toEqual(["10:00/0 > 11:00/0 *", "09:55/1 > 11:00/0"]);
    // Column 0 is busy until 10:00, while this one is still in column 2: it only turns into it later.
    const turning = [row(1, "09:00-10:00", 0), row(2, "09:00-09:50", 2), row(3, "11:00-12:00", 0)];
    expect(at(turning, "12:00")).toEqual(["10:00/0 > 11:00/0 *", "09:50/2 > 11:00/0"]);
  });

  test("a Dot in its column is in its way too", () => {
    const rows = [row(1, "09:00-10:00", 0), row(2, "09:00-09:40", 1), row(3, "09:50", 1), row(4, "11:00-12:00", 0)];
    expect(at(rows, "12:00")).toEqual(["10:00/0 > 11:00/0 *", "09:50/1 > 11:00/0"]);
  });

  test("a junction is one station: no two ghosts on one path", () => {
    const joined = [row(1, "09:00-10:00", 0), row(2, "10:00", 0), row(3, "09:30-10:00", 0, 1), row(4, "11:00-12:00", 0)];
    const ghosts = gapGhosts(joined, hm("12:00"), 240);
    expect(read(ghosts)).toEqual(["10:00/0 > 11:00/0 *"]);
    expect(ghosts[0].from.slot).toBe(0); // the centre before a side slot
  });
});

describe("up to now (Q4, Q19)", () => {
  test("only an empty stretch ending at Now can be shorter than five minutes on the canvas", () => {
    const rows = [row(1, "09:00-10:00"), row(2, "10:03-11:00")];
    const canvas = (now: string, limit = 60) => gapGhosts(rows, hm(now), limit, "canvas");
    expect(canvas("10:59")).toEqual([]);
    expect(canvas("11:00")).toEqual([]);
    expect(read(canvas("11:03"))).toEqual(["11:00/0 > 11:03/0 *"]);
    expect(canvas("11:03", 0)).toEqual([]);
    expect(canvas("12:01")).toEqual([]);
  });

  test("straight down from the last end; its time is not saved yet", () => {
    const ghosts = gapGhosts([row(1, "09:00-10:00", 2, 1)], hm("11:00") + 0.5, 240);
    expect(read(ghosts)).toEqual(["10:00/2 > 11:01/2 *"]);
    expect(ghosts[0].to).toEqual({ id: null, at: null, abs: 660.5, col: 2, slot: 1 });
  });

  test("a second and third, each from its own end", () => {
    expect(at([row(1, "09:00-10:00", 0), row(2, "09:00-09:50", 2), row(3, "09:00-09:40", 1)], "11:00")).toEqual(["10:00/0 > 11:00/0 *", "09:50/2 > 11:00/2", "09:40/1 > 11:00/1"]);
  });

  test("none while something runs at now, planned or Doing", () => {
    expect(at([row(1, "09:00-10:00"), row(2, "10:30-12:00", 1)], "11:00")).toEqual(["10:00/0 > 10:30/1 *"]);
    expect(at([row(1, "09:00-10:00"), row(2, "10:30-11:00", 1)], "11:00")).toEqual(["10:00/0 > 10:30/1 *"]); // a Doing ends at now
  });

  test("none in the future: not between planned activities, nor up to one", () => {
    expect(at([row(1, "09:00-10:00"), row(2, "12:00-13:00"), row(3, "14:00-15:00")], "11:00")).toEqual(["10:00/0 > 11:00/0 *"]);
    expect(at([row(2, "12:00-13:00"), row(3, "14:00-15:00")], "11:00")).toEqual([]);
  });

  test("its key holds while now moves on, so it never starts over", () => {
    const key = (now: string) => gapGhosts([row(1, "09:00-10:00")], hm(now), 240)[0].key;
    expect(key("11:00")).toBe(key("11:07"));
  });
});

describe("the limits (Q6, Q7)", () => {
  test("from 5 minutes to the limit, both included", () => {
    const gap = (minutes: number, hours: number) => at([row(1, "09:00-10:00"), row(2, `${clock(600 + minutes)}-20:00`)], "20:00", hours).length;
    expect([gap(4, 1), gap(5, 1), gap(60, 1), gap(61, 1), gap(61, 2)]).toEqual([0, 1, 1, 0, 1]);
  });

  test("off: none", () => {
    expect(gapGhosts([row(1, "09:00-10:00")], hm("11:00"), 0)).toEqual([]);
  });
});

// A seeded generator, so a failure repeats.
function random(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

describe("on 400 random days", () => {
  const days = Array.from({ length: 400 }, (_, seed) => {
    const next = random(seed + 1);
    const rows: GapRow[] = [];
    let t = 0;
    for (let i = 0; i < 24; i++) {
      t += Math.floor(next() * 70);
      const length = next() < 0.15 ? 0 : Math.floor(next() * 90);
      const turned = next() < 0.3;
      const col = Math.floor(next() * 3);
      const slot = Math.floor(next() * 3) - 1;
      rows.push({
        id: i,
        startAt: `start-${i}`,
        endAt: `end-${i}`,
        span: { startAbs: t, endAbs: t + length, startCol: col, endCol: turned && length ? (col + 1) % 3 : col, startSlot: slot, endSlot: slot, turnMin: null },
      });
    }
    return { rows, now: Math.floor(t * 0.8) };
  });

  test("a click lands where its ghost shows: the same columns and slots (R2)", () => {
    let seen = 0;
    for (const { rows, now } of days) {
      const others = rows.filter((r) => r.span.startAbs <= now).flatMap((r) => partsOf(r.span));
      for (const g of gapGhosts(rows, now, 240)) {
        seen++;
        const landed = joinedLanding({ start: g.from.abs, end: g.to.abs }, g.from, g.to, others);
        expect(landed).toEqual({ startCol: g.from.col, startSlot: g.from.slot, endCol: g.to.col, endSlot: g.to.slot });
      }
    }
    expect(seen).toBeGreaterThan(1000);
  });

  test("a first ghost meets no activity; three at most in a gap; no two on one path", () => {
    for (const { rows, now } of days) {
      const ghosts = gapGhosts(rows, now, 240);
      for (const g of ghosts.filter((x) => x.first)) {
        expect(rows.some((r) => r.span.startAbs < g.to.abs && r.span.endAbs > g.from.abs)).toBe(false);
      }
      const gaps = new Map<string, string[]>();
      for (const g of ghosts) gaps.set(g.gap, [...(gaps.get(g.gap) ?? []), `${g.from.abs}/${g.from.col}-${g.to.abs}/${g.to.col}`]);
      for (const paths of gaps.values()) {
        expect(paths.length).toBeLessThanOrEqual(3);
        expect(new Set(paths).size).toBe(paths.length);
      }
    }
  });

  test("reading only the days near a place gives the same ghosts there as reading everything (R3)", () => {
    const DAY = 1440;
    const all: GapRow[] = [];
    days.slice(0, 40).forEach(({ rows }, d) => rows.forEach((r) => all.push({ ...r, id: r.id + d * 100, span: { ...r.span, startAbs: r.span.startAbs + d * 1500, endAbs: r.span.endAbs + d * 1500 } })));
    const now = 45 * DAY + 600;
    const limit = 24 * 60;
    const whole = gapGhosts(all, now, limit);
    const near = (ghosts: GapGhost[], from: number, to: number) => read(ghosts.filter((g) => g.to.abs >= from && g.from.abs <= to));
    for (let d = 1; d < 46; d += 3) {
      const [from, to] = [d * DAY, (d + 1) * DAY];
      const rows = all.filter((r) => r.span.endAbs >= from - 2 * DAY && r.span.startAbs <= to + 2 * DAY);
      expect(near(gapGhosts(rows, now, limit), from, to)).toEqual(near(whole, from, to));
    }
  });
});
