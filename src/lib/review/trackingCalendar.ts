import type { ActivityObject, Category } from "../models/types";
import { todayIso, validIso } from "../time/datePicker";
import { aoDaySegments } from "../timeline/aoInterval";
import { resolveEndAt } from "../timeline/doing";
import { MINUTES_PER_DAY, parseLocalDate } from "../timeline/timeMath";
import { matchHomeFilter, type HomeFilter } from "./homeFilter";

export interface TrackingTab {
  /** A category is saved by UUID. Numeric ids can be reused after a replace import. */
  key: string;
  goal: number;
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
  hint?: string;
}

function dateOk(value: unknown): value is string {
  return typeof value === "string" && value >= "1000-01-01" && validIso(value) !== null;
}

function validTab(tab: TrackingTab): boolean {
  return !!tab && typeof tab.key === "string" && /^(all|uncategorized|category:.+|topic:.*)$/s.test(tab.key)
    && Number.isInteger(tab.goal) && tab.goal > 0 && tab.goal <= MINUTES_PER_DAY
    && dateOk(tab.month) && tab.month.endsWith("-01")
    && (tab.selected === null || dateOk(tab.selected));
}

export function readCalendars(raw: string | null): TrackingCalendars {
  if (raw) {
    try {
      const saved: TrackingCalendars = JSON.parse(raw);
      if (Array.isArray(saved.tabs) && Number.isInteger(saved.active)
        && saved.active >= 0 && saved.active < saved.tabs.length && saved.tabs.every(validTab)) return saved;
    } catch {
      // An unreadable UI preference must not prevent the app from opening.
    }
  }
  const today = todayIso();
  return { active: 0, tabs: [{ key: "all", goal: 120, month: today.slice(0, 7) + "-01", selected: today }] };
}

export function trackingOptions(
  flat: { category: Category; depth: number }[],
  activities: ActivityObject[],
): TrackingOption[] {
  const options: TrackingOption[] = [{ key: "all", label: "All activities", filter: null }];
  const path: string[] = [];
  for (const { category, depth } of flat) {
    path.length = depth;
    path.push(category.name);
    options.push({
      key: "category:" + category.uuid, label: path.join(" › "), hint: "Tag",
      filter: category.id, swatch: category.colour ?? undefined,
    });
  }
  options.push({ key: "uncategorized", label: "Uncategorized", filter: "uncategorized" });
  const topics = new Map(activities.map((a) => [a.topic, a.colour]));
  for (const topic of [...topics.keys()].sort((a, b) => a.localeCompare(b))) {
    const filter = `topic:${topic}` as const;
    options.push({ key: filter, label: topic || "Untitled", filter, hint: "Activity", swatch: topics.get(topic) ?? undefined });
  }
  return options;
}

/** Match Review's day boundaries and rounding, counting a tagged activity once even if it has several tags. */
export function trackingDays(activities: ActivityObject[], month: string, filter: HomeFilter, now: Date) {
  const days = new Map<string, { minutes: number; first: number }>();
  const boundary = parseLocalDate(month);
  const from = boundary.getTime();
  const to = boundary.setMonth(boundary.getMonth() + 1);
  for (const ao of activities) {
    if (!matchHomeFilter(ao, filter) || Date.parse(ao.start_at) >= to || Date.parse(resolveEndAt(ao.end_at, now)) < from) continue;
    for (const part of aoDaySegments(ao.start_at, ao.end_at, now)) {
      if (part.date.slice(0, 7) !== month.slice(0, 7)) continue;
      const day = days.get(part.date) ?? { minutes: 0, first: part.startMinutes };
      day.minutes += Math.max(0, Math.round(part.endMinutes - part.startMinutes));
      day.first = Math.min(day.first, part.startMinutes);
      days.set(part.date, day);
    }
  }
  return days;
}

/** Above three laps the number reports completed goals. The outer ring still shows the latest fraction. */
export function goalLaps(minutes: number, goal: number): number[] {
  const count = Math.min(3, Math.ceil(minutes / goal));
  return Array.from({ length: count }, (_, i) => i === count - 1 && minutes % goal ? (minutes % goal) / goal : 1);
}
