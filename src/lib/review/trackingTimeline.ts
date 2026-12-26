import { MINUTES_PER_DAY } from "../timeline/timeMath";
import type { TrackingEntry } from "./trackingCalendar";

interface Bar {
  start: number;
  end: number;
  lane: number;
  entry?: TrackingEntry;
  count?: number;
}

const stackLimit = 3;
const pageSize = 8;

export function activityPage(entries: TrackingEntry[], requested: number) {
  const pages = Math.max(1, Math.ceil(entries.length / pageSize));
  const index = Math.min(pages - 1, requested);
  return { index, pages, rows: entries.slice(index * pageSize, (index + 1) * pageSize) };
}

// A marker is 12px across. A numbered stack needs 24px. Allow a 2px gap,
// including at midnight where the mark is inset to stay inside the chart.
function markerSpace(group: TrackingEntry[], width: number) {
  const start = group[0].startMinutes;
  const end = group[group.length - 1].startMinutes;
  const middle = (start + end) / 2;
  const radius = group.length > stackLimit ? 12 : 6;
  const x = Math.max(radius, Math.min(width - radius, middle * width / MINUTES_PER_DAY));
  return { middle, left: x - radius, right: x + radius };
}

function startGroups(entries: TrackingEntry[], width: number) {
  const groups: TrackingEntry[][] = [];
  for (const entry of entries) {
    const last = groups[groups.length - 1];
    if (!last || (entry.startMinutes - last[last.length - 1].startMinutes) * width / MINUTES_PER_DAY >= 14) {
      groups.push([entry]);
    } else last.push(entry);
  }
  // A number may crowd the next stack even when the two first markers fit.
  const spaced: TrackingEntry[][] = [];
  for (const group of groups) {
    const last = spaced[spaced.length - 1];
    if (last && markerSpace(group, width).left - markerSpace(last, width).right < 2) {
      for (const entry of group) last.push(entry);
    } else spaced.push(group);
  }
  return spaced;
}

function startMarkers(groups: TrackingEntry[][], width: number): Bar[] {
  return groups.flatMap<Bar>(group => {
    if (group.length > stackLimit) {
      const { middle } = markerSpace(group, width);
      return [{ start: middle, end: middle, lane: 0, count: group.length }];
    }
    return group.map((entry, lane) => ({ entry, lane, start: entry.startMinutes, end: entry.startMinutes }));
  });
}

// Split only where the number of simultaneous activities changes. Keep each
// continuing bar in its lane. When the fourth ends, resume individual bars.
function durationChanges(entries: TrackingEntry[], bars: Bar[]) {
  const events = new Map<number, TrackingEntry[]>();
  for (const entry of entries) {
    if (entry.startMinutes === entry.endMinutes) {
      bars.push({ start: entry.startMinutes, end: entry.endMinutes, lane: 0, entry });
      continue;
    }
    for (const minute of [entry.startMinutes, entry.endMinutes]) {
      const changes = events.get(minute) ?? [];
      changes.push(entry);
      events.set(minute, changes);
    }
  }
  return events;
}

function extendBars(active: Set<TrackingEntry>, start: number, end: number, lanes: (Bar | undefined)[], bars: Bar[]) {
  const visible: (TrackingEntry | undefined)[] = active.size > stackLimit ? [undefined] : Array.from(active);
  for (const [lane, bar] of lanes.entries()) {
    if (bar && !visible.includes(bar.entry)) lanes[lane] = undefined;
  }
  for (const entry of visible) {
    const previous = lanes.find(bar => bar && bar.entry === entry);
    if (previous) {
      previous.end = end;
      continue;
    }
    const empty = lanes.indexOf(undefined);
    const lane = empty < 0 ? lanes.length : empty;
    const bar = { start, end, lane, entry };
    lanes[lane] = bar;
    bars.push(bar);
  }
}

function durationBars(entries: TrackingEntry[]) {
  const bars: Bar[] = [];
  const events = durationChanges(entries, bars);
  const active = new Set<TrackingEntry>();
  const lanes: (Bar | undefined)[] = [];
  const times = Array.from(events.keys()).sort((a, b) => a - b);
  for (const [index, start] of times.entries()) {
    for (const entry of events.get(start)!) {
      if (entry.endMinutes === start) active.delete(entry);
      else active.add(entry);
    }
    if (active.size) extendBars(active, start, times[index + 1], lanes, bars);
    else lanes.length = 0;
  }
  return bars;
}

// Keep the largest gaps between captions. A group of short or overlapping
// activities stays together even when there is room for another caption.
function durationGroups(entries: TrackingEntry[], scale: number) {
  const groups: TrackingEntry[][] = [];
  let through = 0;
  for (const [i, entry] of entries.entries()) {
    const previous = entries[i - 1];
    const distance = previous && (entry.startMinutes + entry.endMinutes - previous.startMinutes - previous.endMinutes) / 2;
    if (previous && (entry.startMinutes < through || distance * scale < 14)) {
      groups[groups.length - 1].push(entry);
    } else groups.push([entry]);
    through = Math.max(through, entry.endMinutes);
  }
  return groups;
}

function captions(groups: TrackingEntry[][], width: number) {
  const spaces = Math.max(1, Math.floor(width / 80));
  if (groups.length <= spaces) return groups;
  const gaps = groups.slice(1).map((group, i) => ({
    index: i + 1,
    gap: group[0].startMinutes - groups[i][groups[i].length - 1].startMinutes,
  }));
  const cuts = gaps.sort((a, b) => b.gap - a.gap).slice(0, spaces - 1).map(g => g.index).sort((a, b) => a - b);
  const starts = [0, ...cuts];
  return starts.map((start, i) => groups.slice(start, starts[i + 1]).flat());
}

export function trackingTimeline(input: TrackingEntry[], counting: boolean, width: number) {
  const entries = [...input].sort((a, b) => a.startMinutes - b.startMinutes || a.id - b.id);
  const scale = width / MINUTES_PER_DAY;
  const clusters = counting ? startGroups(entries, width) : durationGroups(entries, scale);
  const bars = counting ? startMarkers(clusters, width) : durationBars(entries);
  const lanes = bars.reduce((n, bar) => Math.max(n, bar.lane + 1), 1);
  const groups = captions(clusters, width);
  let left = 0;
  const labels = groups.map(group => {
    const start = group[0].startMinutes;
    const end = group.reduce((latest, e) => Math.max(latest, counting ? e.startMinutes : e.endMinutes), start);
    const anchor = (start + end) / 2 * scale;
    const preferred = group.length > 1 ? 100 : 88;
    const size = Math.min(width / groups.length, groups.length === 1 ? 160 : preferred);
    const label = { entries: group, width: size, anchor, left: Math.max(left, anchor - size / 2) };
    left = label.left + size;
    return label;
  });
  let right = width;
  for (let i = labels.length - 1; i >= 0; i--) {
    const label = labels[i];
    label.left = Math.min(label.left, right - label.width);
    right = label.left;
  }
  const details = groups.flatMap(group => group.length > 1 ? group : []);
  return { bars, lanes, labels, details };
}
