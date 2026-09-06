import type { ActivityObject } from "../models/types";
import {
  aoDaySegments,
  aoDurationMinutes,
  aoTouchesDate,
} from "../timeline/aoInterval";
import { formatMinutesToTime } from "../timeline/timeMath";

export interface DayActivityRow {
  id: number;
  topic: string;
  colour: string | null;
  start_time: string;
  end_time: string;
  durationMinutes: number;
}

export interface CategoryBucket {
  /** Display name — "Uncategorized" until Category UI exists. */
  name: string;
  durationMinutes: number;
  activityCount: number;
}

export interface DaySummary {
  date: string;
  totalMinutes: number;
  categories: CategoryBucket[];
  activities: DayActivityRow[];
}

/** Full AO duration in minutes (dots → 0). */
export function activityDurationMinutes(ao: ActivityObject): number {
  return aoDurationMinutes(ao.start_at, ao.end_at);
}

/** Format minutes as "2h 15m", "45m", or "0m". */
export function formatDuration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m === 0) return "0m";
  const h = Math.floor(m / 60);
  const rem = m % 60;
  if (h === 0) return `${rem}m`;
  if (rem === 0) return `${h}h`;
  return `${h}h ${rem}m`;
}

/** Percent of total (0–100); 0 when total is 0. */
export function sharePercent(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

/**
 * Build daily summary for `date` (YYYY-MM-DD).
 * Soft-deleted rows are assumed already filtered from `activities`.
 * Minutes counted are the portion that falls on that local day.
 */
export function buildDaySummary(
  activities: ActivityObject[],
  date: string,
): DaySummary {
  const day = activities
    .filter((a) => aoTouchesDate(a.start_at, a.end_at, date))
    .slice()
    .sort((a, b) => a.start_at.localeCompare(b.start_at) || a.id - b.id);

  const rows: DayActivityRow[] = day.map((a) => {
    const seg = aoDaySegments(a.start_at, a.end_at).find(
      (s) => s.date === date,
    );
    const startMinutes = seg?.startMinutes ?? 0;
    const endMinutes = seg?.endMinutes ?? 0;
    const durationMinutes = Math.max(0, Math.round(endMinutes - startMinutes));
    return {
      id: a.id,
      topic: a.topic,
      colour: a.colour,
      start_time: formatMinutesToTime(startMinutes),
      end_time: formatMinutesToTime(endMinutes),
      durationMinutes,
    };
  });

  const totalMinutes = rows.reduce((sum, r) => sum + r.durationMinutes, 0);

  const categories: CategoryBucket[] =
    rows.length === 0
      ? []
      : [
          {
            name: "Uncategorized",
            durationMinutes: totalMinutes,
            activityCount: rows.length,
          },
        ];

  return { date, totalMinutes, categories, activities: rows };
}
