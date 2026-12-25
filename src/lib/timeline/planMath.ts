import { GROUP_MAX_ABS_MIN } from "./group";
import { columnAtMinute } from "./lineColumns";
import { isDoingEnd } from "./doing";
import { FINE_SNAP_MINUTES } from "./timeMath";
import type { ActivityObject } from "../models/types";
import type { ManipState } from "./canvasKit/types";

/**
 * A plan member dragged on Home moves the whole plan: the start delta snapped to `step` minutes
 * (the zoom's unit, T60), no soft join. Its ends don't resize ("skip": nothing to settle).
 */
export function planDragCommit(
  m: Pick<ManipState, "mode" | "previewStartAbs" | "originStartAbs" | "originEndAbs">,
  step: number,
): { startAbs: number; endAbs: number } | "skip" {
  if (m.mode !== "move" && m.mode !== "dot") return "skip";
  const deltaMin = Math.round((m.previewStartAbs - m.originStartAbs) / step) * step;
  return { startAbs: m.originStartAbs + deltaMin, endAbs: m.originEndAbs + deltaMin };
}

/** Nearest whole-minute local instant, as UTC ISO (T60; was 5 minutes). */
export function snapNowIso(now: Date = new Date()): string {
  const local = new Date(now.getTime());
  const mins = local.getHours() * 60 + local.getMinutes() + local.getSeconds() / 60;
  const snapped = Math.round(mins / FINE_SNAP_MINUTES) * FINE_SNAP_MINUTES;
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

export { latestMinutes as groupSpanMinutes } from "./group";

export interface PomodoroDraft {
  workMin: number;
  breakMin: number;
  cycles: number;
  lastBreak: boolean;
  focusTopic: string;
  breakTopic: string;
  focusColour: string;
  breakColour: string;
  focus?: IntervalDetails;
  pause?: IntervalDetails;
  long?: { every: number; minutes: number; details?: IntervalDetails };
}

interface IntervalDetails {
  topic: string;
  colour: string;
  note: string | null;
  category_ids: number[];
}

export interface PomodoroRow extends IntervalDetails {
  offset_min: number;
  duration_min: number;
}

/** Focus/Break lines. Break 0 omits Break rows. Last break off drops the final Break. */
export function buildPomodoroRows(
  draft: PomodoroDraft,
  appendAt: number,
): PomodoroRow[] {
  const rows: PomodoroRow[] = [];
  if (!Number.isInteger(draft.cycles) || draft.cycles > GROUP_MAX_ABS_MIN) return [];
  let offset = appendAt;
  const focus = draft.focus ?? { topic: draft.focusTopic, colour: draft.focusColour, note: null, category_ids: [] };
  const pause = draft.pause ?? { topic: draft.breakTopic, colour: draft.breakColour, note: null, category_ids: [] };
  for (let i = 1; i <= draft.cycles; i++) {
    rows.push({ ...focus, offset_min: offset, duration_min: draft.workMin });
    offset += draft.workMin;
    if (!draft.lastBreak && i === draft.cycles) break;
    const long = draft.long && i % draft.long.every === 0 ? draft.long : undefined;
    const minutes = long?.minutes ?? draft.breakMin;
    if (minutes > 0) {
      rows.push({ ...(long?.details ?? pause), offset_min: offset, duration_min: minutes });
      offset += minutes;
    }
  }
  return rows;
}

export function pomodoroFits(rows: PomodoroRow[]): boolean {
  if (!rows.length || rows.some(r => !Number.isInteger(r.offset_min) || r.offset_min < 0 ||
    !Number.isInteger(r.duration_min) || r.duration_min < 1)) return false;
  const end = Math.max(...rows.map((r) => r.offset_min + r.duration_min));
  return end <= GROUP_MAX_ABS_MIN;
}

type ClockPlan = { uuid: string; origin_at: string; member_ids: number[] };
export type FocusChoice = { activity: string; plan?: string };

function clockText(ms: number) {
  const total = Math.floor(Math.max(0, ms) / 1000);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map(n => String(n).padStart(2, "0")).join(":");
}

export function ongoing(ao: ActivityObject, now: number) {
  return !ao.deleted_at && Date.parse(ao.start_at) <= now &&
    (isDoingEnd(ao.end_at) || now < Date.parse(ao.end_at));
}

function soonest(rows: ActivityObject[], field: "start_at" | "end_at") {
  const at = (row: ActivityObject) => isDoingEnd(row[field]) ? Infinity : Date.parse(row[field]);
  return rows.reduce<ActivityObject | undefined>((best, row) =>
    !best || at(row) < at(best) ? row : best, undefined);
}

function leftmost(live: ActivityObject[], now: number) {
  let row: ActivityObject | undefined;
  let lane = Infinity;
  for (const ao of live) {
    const start = Date.parse(ao.start_at);
    const end = isDoingEnd(ao.end_at) ? now : Date.parse(ao.end_at);
    const col = columnAtMinute(ao, (now - start) / 60000, (end - start) / 60000) ?? Infinity;
    if (!row || col < lane) { row = ao; lane = col; }
  }
  return row;
}

function clockResult(row: ActivityObject, now: number, manual: boolean, gap = false) {
  let delta = Date.parse(row.end_at) - now;
  if (gap) delta = Date.parse(row.start_at) - now;
  else if (isDoingEnd(row.end_at)) delta = now - Date.parse(row.start_at);
  return {
    id: gap ? null : row.id, manual,
    face: { hms: clockText(delta), topic: (gap ? "Next · " : "") + (row.topic.trim() || "untitled") },
  };
}

function planTimer(running: ActivityObject[], waiting: ActivityObject[], now: number, manual: boolean) {
  const current = soonest(running, "end_at");
  if (current) return clockResult(current, now, manual);
  const next = soonest(waiting, "start_at");
  return next && clockResult(next, now, manual, true);
}

/** Selection never participates in the clock. A Plan owns its gaps from origin until its last end. */
export function resolveFocus(activities: ActivityObject[], plans: ClockPlan[], now: number, choice?: FocusChoice) {
  const live = activities.filter(ao => ongoing(ao, now));
  const members = new Map<number, ClockPlan>();
  for (const plan of plans) for (const id of plan.member_ids) members.set(id, plan);
  const running = live.filter(a => members.has(a.id));
  const waiting = activities.filter(a => {
    const plan = members.get(a.id);
    return plan && !a.deleted_at && Date.parse(plan.origin_at) <= now && now < Date.parse(a.start_at);
  });
  if (choice) {
    const pin = live.find(ao => ao.uuid === choice.activity && members.get(ao.id)?.uuid === choice.plan);
    if (pin) return clockResult(pin, now, true);
    if (choice.plan) {
      const belongs = (a: ActivityObject) => members.get(a.id)?.uuid === choice.plan;
      const timer = planTimer(running.filter(belongs), waiting.filter(belongs), now, true);
      if (timer) return timer;
    }
  }
  const automatic = planTimer(running, waiting, now, false);
  if (automatic) return automatic;
  const row = leftmost(live, now);
  return row ? clockResult(row, now, false) : null;
}
