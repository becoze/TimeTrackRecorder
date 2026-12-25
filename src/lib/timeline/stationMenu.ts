// The station menus (V3.4 T65): which buttons a station shows, where each action puts it, and when
// both stations of the selected Line show theirs. Plain maths on one row's span; the shell turns the
// results into a held move (T68), the component draws the buttons (T64's pick: A · Bare, Auto, centred).
import type { JunctionFacts } from "./junctionMode";
import { placeStation, type StationKey, type StationSpan } from "./stationMoves";
import { stationTraits, type RowFacts } from "./stationTraits";

/** A menu button, in the order it shows (T64 Q15); `junction` toggles junction mode (Q27a); `straighten` (T66 Q18); `autoTurn` (T67 Q6); `delete` (V3.4 T70 Q2). */
export type MenuAction = "focus" | "release" | "up" | "down" | "play" | "pause" | "now" | "straighten" | "autoTurn" | "spread-up" | "spread-down" | "junction" | "delete";

/** What a station's menus depend on. */
export interface MenuFacts extends RowFacts {
  station: StationKey;
  /** Home: a clock for Now and Doing for play / pause; the sandbox has neither (Q10). */
  clock: boolean;
  /** Doing may start here (`canStartDoing`): no play on a future activity or a plan member (Q15). */
  canPlay: boolean;
  focus?: "focus" | "release";
  /** The station is in a junction: its mode's facts (Q36); absent otherwise. */
  junction?: JunctionFacts | null;
  /** The Line turns (its stations in two places): Straighten shows (T66 Q18). */
  turned?: boolean;
}

/** A station's buttons: two columns, and which of them are greyed or pressed. */
export interface MenuColumns {
  left: MenuAction[];
  right: MenuAction[];
  greyed: MenuAction[];
  pressed: MenuAction[];
}

/**
 * The right column, on the Line: Straighten on a turned Line (any of its stations; columns only, T66
 * Q42), Auto turn on any Line (T67 Q6), Spread on a Dot, and Delete last on every station (V3.4 T70 Q2).
 * The grip left it (T70 Q1).
 */
function rightColumn(f: MenuFacts): MenuAction[] {
  // Spread changes a Dot's time: only when its time is free.
  if (f.station === "dot") return stationTraits(f, "dot").time === "free" ? ["spread-up", "spread-down", "delete"] : ["delete"];
  return f.turned ? ["straighten", "autoTurn", "delete"] : ["autoTurn", "delete"];
}

function baseColumns(f: MenuFacts): { left: MenuAction[]; right: MenuAction[] } {
  const right = rightColumn(f);
  // A station's left column moves its time (V3.4 T74 Q13): at now it offers only pause (a Doing can
  // always be stopped, a plan member's too); the plan's time, nothing.
  const time = stationTraits(f, f.station).time;
  if (time === "now") return { left: ["pause"], right };
  if (time === "plan") return { left: [], right };
  const left: MenuAction[] = ["up", "down"];
  if (f.clock && f.station !== "start" && f.canPlay) left.push("play");
  if (f.clock) left.push("now");
  return { left, right };
}

/**
 * A station's two columns: left acts on the station, right on the Line (Q9, Q12, Q13, Q15, Q16). A
 * junction station adds the junction-mode toggle last on the left, greyed when locked, pressed when
 * on (Q36, Q41, Q52); with the mode on play, Spread, Straighten, Auto turn and Delete grey (T66 Q19, T67 Q6, T70 Q3), and Now when a
 * running start is in it (Q27b, Q61, Q64).
 */
export function menuColumns(f: MenuFacts): MenuColumns {
  const { left, right } = baseColumns(f);
  if (f.focus && f.station !== "dot") right.unshift(f.focus);
  const j = f.junction;
  if (!j) return { left, right, greyed: [], pressed: [] };
  left.push("junction");
  const greyed: MenuAction[] = j.locked ? ["junction"] : [];
  if (j.on) greyed.push("play", "spread-up", "spread-down", "straighten", "autoTurn", "delete", ...(j.nowBlocked ? (["now"] as const) : []));
  return { left, right, greyed: greyed.filter((a) => left.includes(a) || right.includes(a)), pressed: j.on ? ["junction"] : [] };
}

/** ▲ / ▼ move 1 minute, with Shift 5, at any zoom (Q22). */
export function nudgeMinutes(action: "up" | "down", shift: boolean): number {
  return (action === "up" ? -1 : 1) * (shift ? 5 : 1);
}

/** How far a move may go: the canvas's clock, and a start before a held end (`holdLimit`; a running Doing's a minute before now, Q13). */
export interface MoveLimits {
  min: number;
  max: number;
  latestStart?: number;
}

/**
 * One station to `abs` (Q13, Q19, Q20). A Dot moves whole. A station reaching or crossing the other
 * merges the Line into a Dot there, in the column of the station that stayed; a start with a
 * `latestStart` (its end held) stops there and never merges. Otherwise the bend rules of a drop (Q6, Q7).
 */
export function moveStation(span: StationSpan, station: StationKey, abs: number, limits: MoveLimits): StationSpan {
  const t = Math.min(limits.max, Math.max(limits.min, abs));
  if (station === "dot") return { ...span, startAbs: t, endAbs: t };
  if (station === "start" && limits.latestStart != null) {
    return placeStation(span, "start", Math.min(t, limits.latestStart), span.startCol);
  }
  const crossed = station === "start" ? t >= span.endAbs : t <= span.startAbs;
  if (crossed) {
    const col = station === "start" ? span.endCol : span.startCol;
    const slot = station === "start" ? span.endSlot : span.startSlot;
    return { startAbs: t, endAbs: t, startCol: col, endCol: col, startSlot: slot, endSlot: slot, turnMin: null };
  }
  return placeStation(span, station, t, station === "start" ? span.startCol : span.endCol);
}

/** Spread's length (Q29). */
const SPREAD_MIN = 10;

/** Spread (Q29): a Dot becomes a 10-minute Line ending (up) or starting (down) at it, in its column. */
export function spreadDot(span: StationSpan, dir: "up" | "down", limits: MoveLimits): StationSpan {
  const t = span.startAbs;
  const other = Math.min(limits.max, Math.max(limits.min, dir === "up" ? t - SPREAD_MIN : t + SPREAD_MIN));
  return dir === "up" ? { ...span, startAbs: other, endAbs: t, turnMin: null } : { ...span, startAbs: t, endAbs: other, turnMin: null };
}

/** A menu button's size and pitch, px (T64 Q13a). */
export const MENU_BUTTON_PX = 24;
/** From a station's centre to its columns' near edges: the ring (8px) and an 8px gap. */
export const MENU_OFFSET_PX = 16;
/** How far a Line's label slides right while its menus show: a column and its gap (T64 Q21). */
export const MENU_LABEL_SHIFT_PX = MENU_BUTTON_PX + 8;

/** A station's menu box height: its taller column. */
export function menuHeight(cols: { left: unknown[]; right: unknown[] }): number {
  return MENU_BUTTON_PX * Math.max(cols.left.length, cols.right.length);
}

/** Auto (T64 Q4, R2d): both stations' menus unless their boxes, each centred on its station, overlap vertically. */
export function bothMenusFit(a: { y: number; h: number }, b: { y: number; h: number }): boolean {
  return Math.abs(a.y - b.y) >= (a.h + b.h) / 2;
}

/** The unfocused station's columns, while both stations' menus show (V3.4 T70 Q8): 24px buttons to 16px. */
export const MENU_UNFOCUSED_SCALE = 2 / 3;

/**
 * A station's hover box (V3.4 T70 Q10): from its left column's outer edge to its right column's, the
 * full-size menu's height, centred on the station; the ring and both gaps inside it.
 */
export function inHoverBox(m: { x: number; y: number; left: unknown[]; right: unknown[] }, p: { x: number; y: number }): boolean {
  const half = MENU_OFFSET_PX + MENU_BUTTON_PX;
  return Math.abs(p.x - m.x) <= half && Math.abs(p.y - m.y) <= menuHeight(m) / 2;
}

/**
 * Which station's menus have focus while both show (V3.4 T70 Q9, Q12): one with its delete open, else
 * the hovered one, else the selected one.
 */
export function focusedStation<K>(selected: K, hovered: K | null, deleting: K | null): K {
  return deleting ?? hovered ?? selected;
}
