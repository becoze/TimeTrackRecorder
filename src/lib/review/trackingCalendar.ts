import { elapsedMinutes, type Span } from "../time/elapsed";
import type { ActivityObject, Category } from "../models/types";
import { todayIso, validIso } from "../time/datePicker";
import { aoDaySegments, aoKind, type AoDaySegment, type AoKind } from "../timeline/aoInterval";
import { isDoingEnd, resolveEndAt } from "../timeline/doing";
import { MINUTES_PER_DAY, parseLocalDate } from "../timeline/timeMath";
import { matchHomeFilter, nameFilter, type HomeFilter, type NameMode } from "./homeFilter";

export interface TrackingSettings {
  /** A category is saved by UUID. Numeric ids can be reused after a replace import. */
  key: string;
  goal: number;
  measure: "duration" | "count";
  countGoal: number;
  mode: NameMode;
}

export function defaultCalendar(): TrackingSettings {
  return { key: "all", goal: 60, measure: "duration", countGoal: 1, mode: "word" };
}

export interface TrackingTab extends TrackingSettings {
  month: string;
  selected: string | null;
}

export interface TrackingCalendars {
  active: number;
  tabs: TrackingTab[];
}

export interface TrackingOption {
  key: string;
  label: string;
  filter: HomeFilter;
  swatch?: string;
}

function dateOk(value: unknown): value is string {
  return typeof value === "string" && value >= "1000-01-01" && validIso(value) !== null;
}

function validTab(tab: TrackingTab): boolean {
  return !!tab && typeof tab.key === "string" && /^(all|uncategorized|category:.+|topic:.*)$/s.test(tab.key)
    && Number.isInteger(tab.goal) && tab.goal > 0 && tab.goal <= MINUTES_PER_DAY
    && (tab.measure === "duration" || tab.measure === "count")
    && Number.isSafeInteger(tab.countGoal) && tab.countGoal > 0
    && ["contains", "word", "exact"].includes(tab.mode)
    && dateOk(tab.month) && tab.month.endsWith("-01")
    && (tab.selected === null || dateOk(tab.selected));
}

export function readCalendars(raw: string | null): TrackingCalendars {
  if (raw) {
    try {
      const saved: TrackingCalendars = JSON.parse(raw);
      if (Array.isArray(saved.tabs) && Number.isInteger(saved.active)
        && saved.active >= 0 && saved.active < saved.tabs.length) {
        // Existing tabs have only a duration goal. Their topic keys were exact name matches.
        const tabs: TrackingTab[] = saved.tabs.map(tab => ({
          ...tab,
          measure: tab.measure ?? "duration",
          countGoal: tab.countGoal ?? 1,
          mode: tab.mode ?? (tab.key.startsWith("topic:") ? "exact" : "word"),
        }));
        if (tabs.every(validTab)) return { active: saved.active, tabs };
      }
    } catch {
      // An unreadable UI preference must not prevent the app from opening.
    }
  }
  const today = todayIso();
  return { active: 0, tabs: [{ ...defaultCalendar(), month: today.slice(0, 7) + "-01", selected: today }] };
}

export function trackingOptions(
  flat: { category: Category; depth: number }[],
): TrackingOption[] {
  const options: TrackingOption[] = [];
  const path: string[] = [];
  for (const { category, depth } of flat) {
    path.length = depth;
    path.push(category.name);
    options.push({
      key: "category:" + category.uuid, label: path.join(" › "),
      filter: category.id, swatch: category.colour ?? undefined,
    });
  }
  return options;
}

export function calendarChoice(tab: TrackingSettings, tags: TrackingOption[]): TrackingOption | undefined {
  const key = tab.key;
  if (key === "all") return { key, label: "All activities", filter: null };
  if (key === "uncategorized") return { key, label: "Untagged", filter: key };
  if (key.startsWith("topic:")) {
    const name = key.slice(6);
    return { key, label: name || "Untitled", filter: nameFilter(name, tab.mode) };
  }
  return tags.find(tag => tag.key === key);
}

export interface TrackingEntry extends AoDaySegment {
  id: number;
  topic: string;
  colour: string | null;
  kind: AoKind;
}

export interface TrackingDay {
  /** Only populated for the inspected date, never persisted. */
  entries: TrackingEntry[];
  minutes: number;
  first: number;
  count: number;
  incoming: string[];
  outgoing: string[];
  doing: string[];
}

function dayParts(ao: ActivityObject, now: Date) {
  if (!isDoingEnd(ao.end_at)) return aoDaySegments(ao.start_at, ao.end_at);
  // As in Review, the shared clock can be behind a Doing started in this minute.
  if (Date.parse(ao.start_at) >= now.getTime()) return aoDaySegments(ao.start_at, ao.start_at);
  // A running span includes the current instant, even at midnight. Closed ends are exclusive.
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  return aoDaySegments(ao.start_at, ao.end_at, now.getTime() === midnight ? new Date(midnight + 1) : now);
}

function addPart(day: TrackingDay, part: AoDaySegment, ao: ActivityObject, today: string, inspected: string | null) {
  const name = ao.topic || "Untitled";
  const running = part.date === today && isDoingEnd(ao.end_at);
  if (part.date === inspected) {
    const kind = isDoingEnd(ao.end_at) && !running ? "line" : aoKind(ao.start_at, ao.end_at);
    day.entries.push({ ...part, id: ao.id, topic: name, colour: ao.colour, kind });
  }
  day.count++;
  day.first = Math.min(day.first, part.startMinutes);
  if (part.role === "end-stub" || part.role === "mid-stub") day.incoming.push(name);
  if (part.role === "start-stub" || part.role === "mid-stub") day.outgoing.push(name);
  if (running) day.doing.push(name);
}

/** Use the same local days as Review. Include an independently inspected date outside the visible month. */
export function trackingDays(activities: ActivityObject[], month: string, filter: HomeFilter, now: Date, inspected: string | null = null) {
  const days = new Map<string, TrackingDay>();
  const spans = new Map<TrackingDay, Span[]>();
  const today = todayIso(now);
  const boundary = parseLocalDate(month);
  const from = boundary.getTime();
  const to = boundary.setMonth(boundary.getMonth() + 1);
  const extra = inspected?.startsWith(month.slice(0, 7)) === false ? parseLocalDate(inspected) : null;
  const start = extra?.getTime();
  const end = extra?.setDate(extra.getDate() + 1);
  for (const ao of activities) {
    const a = Date.parse(ao.start_at);
    const b = Date.parse(resolveEndAt(ao.end_at, now));
    if ((a >= to || b < from) && (start === undefined || end === undefined || a >= end || b < start)) continue;
    if (!matchHomeFilter(ao, filter)) continue;
    for (const part of dayParts(ao, now)) {
      if (part.date !== inspected && !part.date.startsWith(month.slice(0, 7))) continue;
      const day = days.get(part.date) ?? { entries: [], minutes: 0, first: part.startMinutes, count: 0, incoming: [], outgoing: [], doing: [] };
      const ranges = spans.get(day) ?? [];
      ranges.push(part);
      spans.set(day, ranges);
      addPart(day, part, ao, today, inspected);
      days.set(part.date, day);
    }
  }
  for (const [day, ranges] of spans) day.minutes = elapsedMinutes(ranges);
  return days;
}

export function goalProgress(value: number, goal: number, measure: TrackingSettings["measure"]) {
  const count = Math.min(2, Math.ceil(value / goal));
  const laps = Array.from({ length: count }, (_, i) => Math.min(1, (value - i * goal) / goal));
  const completed = Math.floor(value / goal);
  let extra = "";
  if (completed > 2) extra = "+" + (completed - 2);
  else if (measure === "count" ? value > 2 * goal : value * 10 > 23 * goal) extra = "+";
  return { laps, extra, turn: (value % goal) / goal };
}
