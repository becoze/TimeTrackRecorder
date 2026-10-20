import { GROUP_MAX_ABS_MIN } from "./groupSpan";
import { latestMinutes } from "./groupSummary";
import { assignLanes } from "./laneLayout";
import { isDoingEnd } from "./doing";
import { SNAP_MINUTES } from "./timeMath";
import type { ActivityObject } from "../models/types";
import type { ManipState } from "./canvasKit/types";

/**
 * A plan member dragged on Home moves the whole plan: the start delta snapped to 5 minutes, no
 * soft join. Its ends don't resize ("skip": nothing to settle).
 */
export function planDragCommit(
  m: Pick<ManipState, "mode" | "previewStartAbs" | "originStartAbs" | "originEndAbs">,
): { startAbs: number; endAbs: number } | "skip" {
  if (m.mode !== "move" && m.mode !== "dot") return "skip";
  const deltaMin = Math.round((m.previewStartAbs - m.originStartAbs) / SNAP_MINUTES) * SNAP_MINUTES;
  return { startAbs: m.originStartAbs + deltaMin, endAbs: m.originEndAbs + deltaMin };
}

/** Nearest 5-minute local instant, as UTC ISO. */
export function snapNowIso(now: Date = new Date()): string {
  const local = new Date(now.getTime());
  const mins = local.getHours() * 60 + local.getMinutes();
  const snapped = Math.round(mins / SNAP_MINUTES) * SNAP_MINUTES;
  local.setSeconds(0, 0);
  local.setHours(0, 0, 0, 0);
  local.setMinutes(snapped);
  return local.toISOString();
}

export function addMinutesIso(iso: string, minutes: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) throw new Error(`Bad instant: ${iso}`);
  return new Date(t + minutes * 60_000).toISOString();
}

/**
 * A plan shift as the DB applies it (`shiftPlanInstance`): start and end move by `ms`,
 * an open (Doing) end stays open, and the row takes `stamp`. Same text as SQLite's
 * `strftime('%Y-%m-%dT%H:%M:%fZ', …)` (pinned by a test).
 */
export function shiftedRow<T extends { start_at: string; end_at: string; updated_at: string }>(
  row: T,
  ms: number,
  stamp: string,
): T {
  const by = (iso: string) => new Date(Date.parse(iso) + ms).toISOString();
  return {
    ...row,
    start_at: by(row.start_at),
    end_at: isDoingEnd(row.end_at) ? row.end_at : by(row.end_at),
    updated_at: stamp,
  };
}

export function groupSpanMinutes(
  members: { offset_min: number; duration_min: number }[],
): number {
  if (members.length === 0) return 0;
  const start = Math.min(...members.map((m) => m.offset_min));
  return Math.max(0, latestMinutes(members) - start);
}

export interface PomodoroDraft {
  workMin: number;
  breakMin: number;
  cycles: number;
  lastBreak: boolean;
  focusTopic: string;
  breakTopic: string;
  focusColour: string;
  breakColour: string;
}

export interface PomodoroRow {
  topic: string;
  colour: string;
  offset_min: number;
  duration_min: number;
}

/** Focus/Break lines. Break 0 omits Break rows. Last break off drops the final Break. */
export function buildPomodoroRows(
  draft: PomodoroDraft,
  appendAt: number,
): PomodoroRow[] {
  const rows: PomodoroRow[] = [];
  let offset = appendAt;
  for (let i = 0; i < draft.cycles; i++) {
    rows.push({
      topic: draft.focusTopic,
      colour: draft.focusColour,
      offset_min: offset,
      duration_min: draft.workMin,
    });
    offset += draft.workMin;
    const wantBreak =
      draft.breakMin > 0 && (draft.lastBreak || i < draft.cycles - 1);
    if (wantBreak) {
      rows.push({
        topic: draft.breakTopic,
        colour: draft.breakColour,
        offset_min: offset,
        duration_min: draft.breakMin,
      });
      offset += draft.breakMin;
    }
  }
  return rows;
}

export function pomodoroFits(rows: PomodoroRow[]): boolean {
  if (rows.length === 0) return false;
  const end = Math.max(...rows.map((r) => r.offset_min + r.duration_min));
  return end <= GROUP_MAX_ABS_MIN;
}

/** Remaining countdown for the leftmost Line that contains now, or null. */
export function countdownFace(
  activities: ActivityObject[],
  laneOf: (id: number) => number | undefined,
  now: Date = new Date(),
): { hms: string; topic: string } | null {
  const nowMs = now.getTime();
  const active = activities.filter((ao) => {
    if (ao.deleted_at || isDoingEnd(ao.end_at)) return false;
    const start = Date.parse(ao.start_at);
    const end = Date.parse(ao.end_at);
    return (
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      end > start &&
      start <= nowMs &&
      nowMs < end
    );
  });
  if (active.length === 0) return null;
  const packed = assignLanes(
    active.map((ao) => ({
      id: ao.id,
      startMinutes: Date.parse(ao.start_at),
      endMinutes: Date.parse(ao.end_at),
      preferredLane: laneOf(ao.id),
    })),
  );
  const laneById = new Map(packed.map((row) => [row.id, row.lane]));
  let best: ActivityObject | null = null;
  let bestLane = Infinity;
  for (const ao of active) {
    const lane = laneById.get(ao.id) ?? 0;
    if (lane < bestLane) {
      bestLane = lane;
      best = ao;
    }
  }
  if (!best) return null;
  const total = Math.max(0, Math.floor((Date.parse(best.end_at) - nowMs) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    hms: `${pad(h)}:${pad(m)}:${pad(s)}`,
    topic: best.topic.trim() || "untitled",
  };
}

/** Remaining `HH:MM:SS` for the leftmost Line that contains now, or null. */
export function countdownHms(
  activities: ActivityObject[],
  laneOf: (id: number) => number | undefined,
  now: Date = new Date(),
): string | null {
  return countdownFace(activities, laneOf, now)?.hms ?? null;
}
