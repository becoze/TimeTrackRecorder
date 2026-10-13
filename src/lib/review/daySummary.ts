import type { ActivityObject, Category } from "../models/types";
import { buildCategoryTree, flattenTree } from "../categories/nest";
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
  /** Tag id; null = "Uncategorized". */
  id: number | null;
  /** Tag name; nested tags show their parents ("Work › Dev"). */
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

const UNCATEGORIZED = "Uncategorized";
const PATH_SEPARATOR = " › ";

/**
 * Time per tag picked on each activity. An activity counts fully in each of its
 * tags (as the Library usage counts do); untagged time goes to "Uncategorized".
 * Longest first, ties in category-tree order, "Uncategorized" last.
 */
function bucketByTag(
  day: ActivityObject[],
  minutes: number[],
  categories: Category[],
): CategoryBucket[] {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const pathOf = (c: Category): string => {
    const parent = c.parent_id == null ? undefined : byId.get(c.parent_id);
    return parent ? `${pathOf(parent)}${PATH_SEPARATOR}${c.name}` : c.name;
  };
  const nodes = new Map(
    flattenTree(buildCategoryTree(categories)).map((n, rank) => [
      n.category.id,
      { category: n.category, rank },
    ]),
  );
  const tagged = new Map<number, { bucket: CategoryBucket; rank: number }>();
  const untagged: CategoryBucket = {
    id: null,
    name: UNCATEGORIZED,
    durationMinutes: 0,
    activityCount: 0,
  };
  const bucketFor = (node: { category: Category; rank: number }) => {
    let entry = tagged.get(node.category.id);
    if (!entry) {
      entry = {
        bucket: {
          id: node.category.id,
          name: pathOf(node.category),
          durationMinutes: 0,
          activityCount: 0,
        },
        rank: node.rank,
      };
      tagged.set(node.category.id, entry);
    }
    return entry.bucket;
  };
  day.forEach((a, i) => {
    const tags = a.category_ids.flatMap((id) => nodes.get(id) ?? []);
    const buckets = tags.length === 0 ? [untagged] : tags.map(bucketFor);
    for (const bucket of buckets) {
      bucket.durationMinutes += minutes[i];
      bucket.activityCount += 1;
    }
  });
  const out = [...tagged.values()]
    .sort(
      (x, y) =>
        y.bucket.durationMinutes - x.bucket.durationMinutes || x.rank - y.rank,
    )
    .map((e) => e.bucket);
  if (untagged.activityCount > 0) out.push(untagged);
  return out;
}

/**
 * Build daily summary for `date` (YYYY-MM-DD).
 * Soft-deleted rows are assumed already filtered from `activities`.
 * Minutes counted are the portion that falls on that local day.
 * `categories` are the live tags (names and tree order for the buckets).
 */
export function buildDaySummary(
  activities: ActivityObject[],
  date: string,
  categories: Category[],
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

  return {
    date,
    totalMinutes,
    categories: bucketByTag(
      day,
      rows.map((r) => r.durationMinutes),
      categories,
    ),
    activities: rows,
  };
}
