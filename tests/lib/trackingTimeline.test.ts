import { expect, test } from "vitest";
import type { TrackingEntry } from "../../src/lib/review/trackingCalendar";
import { trackingTimeline, activityPage } from "../../src/lib/review/trackingTimeline";

function entry(id: number, start: number, end = start + 60): TrackingEntry {
  return { id, startMinutes: start, endMinutes: end, topic: "Task " + id, colour: null,
    date: "2026-12-25", role: "full", kind: start === end ? "dot" : "line" };
}

test("the timeline labels stay inside the panel and only crowded entries get extra rows", () => {
  const first = entry(1, 0);
  const last = entry(3, 1439, 1440);
  const middle = entry(2, 720);
  const rows = [last, first, middle];
  const wide = trackingTimeline(rows, false, 310);
  expect(wide.labels.map(g => g.entries[0].id)).toEqual([1, 2, 3]);
  expect(wide.details).toEqual([]);
  expect(wide.labels[0].left).toBe(0);
  expect(wide.labels[2].left + wide.labels[2].width).toBe(310);
  const narrow = trackingTimeline(rows, false, 190);
  expect(narrow.labels).toHaveLength(2);
  expect(narrow.details).toHaveLength(2);
  expect(rows[0]).toBe(last);
  expect(trackingTimeline([], false, 0).labels).toEqual([]);
});

test("adjacent five-minute entries stay distinct, ordered and reachable eight at a time", () => {
  const rows = Array.from({ length: 36 }, (_, i) => entry(i, 540 + i * 5, 545 + i * 5));
  const { labels, details, bars, lanes } = trackingTimeline([...rows, entry(50, 950)], false, 300);
  expect(labels.map(l => l.entries.length)).toEqual([36, 1]);
  expect(lanes).toBe(1);
  expect(bars).toHaveLength(37);
  const pages = Array.from({ length: 5 }, (_, index) => activityPage(details, index));
  expect(pages.map(p => p.rows.length)).toEqual([8, 8, 8, 8, 4]);
  expect(pages.flatMap(p => p.rows)).toEqual(rows);
  expect(activityPage(details.slice(0, 8), 4)).toEqual({ index: 0, pages: 1, rows: rows.slice(0, 8) });
});

test("count shows starts regardless of duration, stacks through three and groups from four", () => {
  const rows = [entry(1, 540, 900), entry(2, 540, 540), entry(3, 540, 545), entry(4, 540)];
  for (const n of [2, 3]) {
    const view = trackingTimeline(rows.slice(0, n), true, 300);
    expect(view.lanes).toBe(n);
    expect(view.bars.map(b => b.lane)).toEqual(n === 2 ? [0, 1] : [0, 1, 2]);
    expect(view.bars[1].entry?.kind).toBe("dot");
    expect(view.bars.every(b => b.start === 540 && b.end === 540)).toBe(true);
  }
  const view = trackingTimeline([...rows, entry(5, 780)], true, 300);
  expect(view.bars).toHaveLength(2);
  expect(view.bars[0]).toMatchObject({ start: 540, count: 4 });
  expect(view.details).toEqual(rows);
});

test("only the crowded part of a duration is combined and all activities retain their labels", () => {
  const rows = [entry(1, 0, 240), entry(2, 60, 240), entry(3, 90, 180), entry(4, 120, 150)];
  const { bars, details, lanes } = trackingTimeline(rows, false, 300);
  expect(lanes).toBe(3);
  expect(details).toEqual(rows);
  expect(bars.filter(b => !b.entry)).toMatchObject([{ start: 120, end: 150 }]);
  expect(bars.filter(b => b.entry?.id === 1)).toMatchObject([{ start: 0, end: 120 }, { start: 150, end: 240 }]);
  expect(trackingTimeline(rows.slice(0, 2), false, 300).lanes).toBe(2);
  const dot = entry(5, 130, 130);
  expect(trackingTimeline([dot], false, 300).bars[0]).toMatchObject({ entry: dot, start: 130, end: 130 });
});

test("dense count badges have room and a series of short starts keeps all its names", () => {
  const rows = Array.from({ length: 36 }, (_, i) => entry(i, 360 + i * 5, 365 + i * 5));
  for (const width of [248, 256, 299, 315]) {
    const { bars, details } = trackingTimeline(rows, true, width);
    expect(bars).toMatchObject([{ count: 36, start: 447.5 }]);
    expect(details).toEqual(rows);
  }
  const clusters = [0, 75, 600].flatMap((start, i) => Array.from({ length: 4 }, (_, j) => entry(i * 4 + j, start)));
  expect(trackingTimeline(clusters, true, 299).bars.map(b => b.count)).toEqual([8, 4]);
});

test("two long touching activities keep their own labels, even when one is Doing", () => {
  const rows = [entry(1, 0, 60), { ...entry(2, 60, 990), kind: "doing" as const }];
  expect(trackingTimeline(rows, false, 299).labels).toHaveLength(2);
});

test("four separated activities fit three captions in time order even when the largest gap is last", () => {
  const rows = [entry(1, 0), entry(2, 90), entry(3, 300), entry(4, 1140)];
  const { labels, details } = trackingTimeline(rows, false, 299);
  expect(labels.map(group => group.entries.map(item => item.id))).toEqual([[1, 2], [3], [4]]);
  expect(details).toEqual(rows.slice(0, 2));
  for (const [i, label] of labels.entries()) {
    if (i) expect(label.left).toBeGreaterThanOrEqual(labels[i - 1].left + labels[i - 1].width);
    expect(label.left + label.width).toBeLessThanOrEqual(299);
  }
});
