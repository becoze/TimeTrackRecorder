// The group sandbox's maths (V3.3 T45: was groupSpan, groupImport and groupSummary): the span,
// the group end, the summary numbers and where an Import stamp lands.
import type { GroupTemplateMember } from "../models/types";
import type { AoKind } from "./aoInterval";
import { formatRelStamp } from "./relAxis";
import { MINUTES_PER_DAY } from "./timeMath";
import { snapAbsMinutes } from "./canvasKit/clock";

/** Floor length of the group sandbox (workspace, not stored). */
export const GROUP_SPAN_DAYS = 7;
export const GROUP_MAX_ABS_MIN = GROUP_SPAN_DAYS * MINUTES_PER_DAY;

/** Keep the start when possible and stop a Line at the end of Day 7. */
export function fitMemberSpan(offset: number, duration: number) {
  const offset_min = Math.min(GROUP_MAX_ABS_MIN, Math.max(0, offset));
  return { offset_min, duration_min: Math.min(GROUP_MAX_ABS_MIN - offset_min, Math.max(0, duration)) };
}

export const GROUP_DAY_NOON = MINUTES_PER_DAY / 2;
/** GroupDayRail ± neighbours; day-pick empty pads on each end of the canvas. */
export const GROUP_DAY_RAIL_RADIUS = 3;

/** Line lengths only; Dots (`duration_min = 0`) add nothing. Gaps don't count. */
export function trackedMinutes(members: GroupTemplateMember[]): number {
  let sum = 0;
  for (const m of members) sum += Math.max(0, m.duration_min);
  return sum;
}

/**
 * Implicit span end: last live member `offset + duration` (whole minutes as stored).
 * The one home of "group end" (summary, append point, import stamp, Review span).
 */
export function latestMinutes(
  members: { offset_min: number; duration_min: number }[],
): number {
  let max = 0;
  for (const m of members) {
    max = Math.max(max, m.offset_min + m.duration_min);
  }
  return max;
}

export function startDayNumber(offsetMin: number): number {
  const idx = Math.floor(Math.max(0, offsetMin) / MINUTES_PER_DAY);
  return Math.min(GROUP_SPAN_DAYS, Math.max(1, idx + 1));
}

function inDayStamp(absMin: number): string {
  const rem =
    ((Math.round(absMin) % MINUTES_PER_DAY) + MINUTES_PER_DAY) %
    MINUTES_PER_DAY;
  return formatRelStamp(rem);
}

function dayNumberAt(absMin: number): number {
  const abs = Math.max(0, Math.round(absMin));
  if (abs >= GROUP_MAX_ABS_MIN) return GROUP_SPAN_DAYS;
  return Math.floor(abs / MINUTES_PER_DAY) + 1;
}

/** Same-day: `6h – 12h`. Cross-day: `Day 1 6h – Day 2 6h`. Dot: in-day stamp. */
export function formatMemberRange(m: GroupTemplateMember): string {
  const start = Math.max(0, m.offset_min);
  if (m.duration_min < 0.01) return inDayStamp(start);
  const end = Math.max(start, start + m.duration_min);
  const sd = startDayNumber(start);
  const ed = dayNumberAt(end);
  const startStamp = inDayStamp(start);
  const endStamp =
    end >= GROUP_MAX_ABS_MIN ? formatRelStamp(MINUTES_PER_DAY) : inDayStamp(end);
  if (sd === ed) return `${startStamp} – ${endStamp}`;
  return `Day ${sd} ${startStamp} – Day ${ed} ${endStamp}`;
}

export interface GroupActivityBlock {
  day: number;
  members: GroupTemplateMember[];
}

/** Members by start day; empty days omitted. Order = offset. */
export function activityBlocks(
  members: GroupTemplateMember[],
): GroupActivityBlock[] {
  const sorted = [...members].sort((a, b) => {
    if (a.offset_min !== b.offset_min) return a.offset_min - b.offset_min;
    return a.id - b.id;
  });
  const blocks: GroupActivityBlock[] = [];
  for (const m of sorted) {
    const day = startDayNumber(m.offset_min);
    const last = blocks[blocks.length - 1];
    if (last && last.day === day) last.members.push(m);
    else blocks.push({ day, members: [m] });
  }
  return blocks;
}

/** A member's mark (V3.2 T26): `duration_min === 0` is a Dot; members are never Doing. */
export function memberKind(m: Pick<GroupTemplateMember, "duration_min">): AoKind {
  return m.duration_min === 0 ? "dot" : "line";
}

export const GROUP_IMPORT_DURATION_MIN = 30;

/** Next Import stamp start. Fits → after latest end. Else park ending at 168h. */
export function importStampOffset(
  members: { offset_min: number; duration_min: number }[],
): number {
  const start = snapAbsMinutes(latestMinutes(members));
  if (start + GROUP_IMPORT_DURATION_MIN <= GROUP_MAX_ABS_MIN) return start;
  return snapAbsMinutes(GROUP_MAX_ABS_MIN - GROUP_IMPORT_DURATION_MIN);
}
