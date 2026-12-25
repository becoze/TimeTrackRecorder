import { elapsedMinutes, type Span } from "../time/elapsed";
import type { ActivityObject, Category } from "../models/types";
import { buildCategoryTree, flattenTree } from "../categories/nest";
import {
  aoDaySegments,
  aoKind,
  type AoKind,
} from "../timeline/aoInterval";
import { formatMinutesToTime } from "../timeline/timeMath";
import { isDoingEnd } from "../timeline/doing";

export interface DayActivityRow {
  id: number;
  topic: string;
  colour: string | null;
  kind: AoKind;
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
  /** The same local-day rows behind each bar, including Dots. */
  segments: Map<number | null, DayActivityRow[]>;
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
export function bucketByTag(
  day: Pick<ActivityObject, "category_ids">[],
  spans: Span[],
  rows: DayActivityRow[],
  categories: Category[],
): Pick<DaySummary, "categories" | "segments"> {
  const parts = new Map<CategoryBucket, Span[]>();
  const segments: DaySummary["segments"] = new Map();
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
      const list = segments.get(bucket.id) ?? [];
      list.push(rows[i]);
      segments.set(bucket.id, list);
      const ranges = parts.get(bucket) ?? [];
      ranges.push(spans[i]);
      parts.set(bucket, ranges);
      bucket.activityCount += 1;
    }
  });
  for (const [bucket, ranges] of parts) bucket.durationMinutes = elapsedMinutes(ranges);
  const out = [...tagged.values()]
    .sort(
      (x, y) =>
        y.bucket.durationMinutes - x.bucket.durationMinutes || x.rank - y.rank,
    )
    .map((e) => e.bucket);
  if (untagged.activityCount > 0) out.push(untagged);
  return { categories: out, segments };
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
  now: Date = new Date(),
): DaySummary {
  const day = activities
    .flatMap((a) => {
      // The shared minute clock can precede a Doing just started at odd seconds.
      const end = isDoingEnd(a.end_at) && Date.parse(a.start_at) >= now.getTime() ? a.start_at : a.end_at;
      const segment = aoDaySegments(a.start_at, end, now).find((s) => s.date === date);
      return segment ? [{ a, segment }] : [];
    })
    .sort((x, y) => x.a.start_at.localeCompare(y.a.start_at) || x.a.id - y.a.id);

  const rows: DayActivityRow[] = day.map(({ a, segment: { startMinutes, endMinutes } }) => {
    const durationMinutes = Math.max(0, Math.round(endMinutes - startMinutes));
    return {
      id: a.id,
      topic: a.topic,
      colour: a.colour,
      kind: aoKind(a.start_at, a.end_at),
      start_time: formatMinutesToTime(startMinutes),
      end_time: formatMinutesToTime(endMinutes),
      durationMinutes,
    };
  });

  const spans = day.map(({ segment }) => segment);

  return {
    date,
    totalMinutes: elapsedMinutes(spans),
    ...bucketByTag(day.map(({ a }) => a), spans, rows, categories),
    activities: rows,
  };
}
