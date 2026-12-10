// The column guide (V3.4 T69 Q13–Q20): while a drag runs, a spotlight round the pointer shows where
// each column starts and each column's number just above the pointer, clear of the dragged row's label
// and time tag; the column the drop will take in Ink. Its edges lie over the background, under the activities;
// its numbers over the activities, so a Line on the main lane doesn't hide them (V3.4 T75 F1); nothing else
// of the canvas changes. (The slot ticks of Q44 were taken out at the T69 check.)
import { canvasFont } from "./font";
import { laneSpineX } from "./laneGeometry";
import { labelHeight, ROW_PX } from "./labelPass";
import { AXIS_WIDTH, LANE_COL_W, LANE_GAP } from "./metrics";

/** The first column's number (Q17): one setting to change it. */
export const FIRST_COLUMN_NUMBER = 0;
/** The spotlight's radius, px (picked in the playground, 2026-11-29). */
export const GUIDE_SPOT_PX = 120;
/** How long the guide fades in or out, s (Q20). */
export const GUIDE_FADE_S = 0.15;
/** The day rail's plain number at the rail unit's cap (tokens.css `--size-rail-near`: 16px × 1.47; Q17). */
const GUIDE_NUMBER_PX = 16 * 1.47;
const PITCH = LANE_COL_W + LANE_GAP;
/** An edge is drawn in pieces this long, each as bright as the spotlight is there. */
const EDGE_PIECE_PX = 6;
/** How far above the pointer the numbers' middle sits, px: clear of the drag's time tag at its height. */
const NUMBER_LIFT_PX = 28;
/** The space kept between the numbers and a label, px. */
const NUMBER_CLEAR_PX = 4;

/** The spotlight at a distance from the pointer: whole within two thirds of its radius, fading to nothing at its edge (Q15). */
export function spotAlpha(d: number, r = GUIDE_SPOT_PX): number {
  const inner = (2 * r) / 3;
  if (d <= inner) return 1;
  return Math.max(0, 1 - (d - inner) / (r - inner));
}

/** Where a drop switches from column `c` to `c + 1` (as `columnAtSpineX` rounds; Q16): halfway between their main lanes (V3.4 T75 Q1). */
export function columnEdgeX(c: number): number {
  return laneSpineX(c) + PITCH / 2;
}

export interface GuideSpec {
  /** The pointer, viewport px. */
  x: number;
  y: number;
  /** The column the drop will land in (Q18). */
  land: { col: number };
  /** The dragged row's top, viewport px: its label sits there, open (T69 check). */
  labelTop?: number;
  /** The fade, 0 … 1 (Q20). */
  alpha: number;
  /** The canvas's height, to keep the numbers inside it (Q19). */
  height: number;
  colours: { line: string; number: string; aim: string };
}

function paintEdges(ctx: CanvasRenderingContext2D, g: GuideSpec) {
  const r = GUIDE_SPOT_PX;
  ctx.strokeStyle = g.colours.line;
  ctx.lineWidth = 1;
  for (let c = 0; columnEdgeX(c) < g.x + r; c++) {
    const x = Math.round(columnEdgeX(c)) + 0.5;
    const dx = Math.abs(x - g.x);
    if (dx >= r || x <= AXIS_WIDTH) continue;
    const h = Math.sqrt(r * r - dx * dx);
    for (let y = g.y - h; y < g.y + h; y += EDGE_PIECE_PX) {
      ctx.globalAlpha = g.alpha * spotAlpha(Math.hypot(dx, y + EDGE_PIECE_PX / 2 - g.y));
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, Math.min(y + EDGE_PIECE_PX, g.y + h));
      ctx.stroke();
    }
  }
}

function paintNumbers(ctx: CanvasRenderingContext2D, g: GuideSpec, y: number) {
  const r = GUIDE_SPOT_PX;
  ctx.font = canvasFont(GUIDE_NUMBER_PX, 700);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let c = 0; laneSpineX(c) < g.x + r; c++) {
    const d = Math.abs(laneSpineX(c) - g.x);
    if (d >= r) continue;
    ctx.globalAlpha = g.alpha * spotAlpha(d);
    ctx.fillStyle = c === g.land.col ? g.colours.aim : g.colours.number;
    ctx.fillText(String(c + FIRST_COLUMN_NUMBER), laneSpineX(c), y);
  }
}

/**
 * Where the numbers' middle sits: above the pointer; above the dragged row's open label when they would
 * meet it; inside the canvas (Q19).
 */
export function numberY(g: GuideSpec): number {
  const half = GUIDE_NUMBER_PX / 2;
  let y = g.y - NUMBER_LIFT_PX;
  if (g.labelTop != null) {
    const top = g.labelTop - ROW_PX / 2 - NUMBER_CLEAR_PX;
    const bottom = g.labelTop + ROW_PX / 2 + labelHeight(3) + NUMBER_CLEAR_PX;
    if (y + half > top && y - half < bottom) y = top - half;
  }
  return Math.max(half + NUMBER_CLEAR_PX, Math.min(g.height - half - NUMBER_CLEAR_PX, y));
}

/** The guide's part under the activities: the column edges. */
export function paintColumnEdges(ctx: CanvasRenderingContext2D, g: GuideSpec) {
  if (g.alpha <= 0) return;
  ctx.save();
  paintEdges(ctx, g);
  ctx.restore();
}

/** The guide's part over the activities: the column numbers (V3.4 T75 F1). */
export function paintColumnNumbers(ctx: CanvasRenderingContext2D, g: GuideSpec) {
  if (g.alpha <= 0) return;
  ctx.save();
  paintNumbers(ctx, g, numberY(g));
  ctx.restore();
}
