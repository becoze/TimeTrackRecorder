// Canvas paint passes shared by Home and Group (V3.3 T41). Each pass is pure: it draws one job
// from a PaintFrame; the canvas shell calls them in a fixed order, so pixels match the old paint().
import {
  JOIN_TOLERANCE_MINUTES,
  JUNCTION_EPS,
  junctionOmitFlags,
  layoutJunctions,
  type JunctionBridge,
  type JunctionNode,
  type SoftJoinContext,
} from "../junctionLayout";
import { maxLabelWidth, type LabelObstacle } from "../labelLayout";
import type { Pt } from "../linePath";
import { labelSpineX, railOf, stationsOf, type ColumnsOf, type ShownX } from "./stations";
import type { GridDay, LoadInSlot } from "./axisLoadIn";
import type { CanvasEntry, LaneBand } from "./bands";
import { snapAbsMinutes } from "./clock";
import type { CanvasColours } from "./colours";
import { drawRoundedRect } from "./draw";
import { canvasFont } from "./font";
import { clampGhostSpineX, laneSpineX } from "./laneGeometry";
import { AXIS_WIDTH, BLOCK_INSET, DOT_RADIUS, LANE0_GUTTER, SPINE_X } from "./metrics";
import { paintAoBlock, type PaintAoBlockOpts } from "./paintBlock";
import { paintHandles } from "./paintHandles";
import { paintJunctionBridge, paintJunctionNode } from "./paintJunction";
import type { DrawPreview, ManipState, PrecisionPhase, PrecisionState } from "./types";

/** Everything a pass needs about the frame being painted. */
export interface PaintFrame {
  ctx: CanvasRenderingContext2D;
  cssW: number;
  cssH: number;
  zoom: number;
  vh: number;
  dayH: number;
  hourH: number;
  dayPick: boolean;
  showAxisText: boolean;
  axisLabelStep: number;
  halfTicks: boolean;
  top: number;
  c: CanvasColours;
  /** Viewport Y for absolute minutes. */
  yView: (abs: number) => number;
}

// ── Axis and grid ────────────────────────────────────────────────────────────

/** One hour line: colour token key, alpha, width and dash. */
export interface GridLine {
  stroke: "border" | "ghost";
  alpha: number;
  width: number;
  dash: number[];
}

/** The hour-line family both canvases draw (V3.3 T46): solid every 6 hours, dotted each hour. */
export const MAJOR_LINE: GridLine = { stroke: "border", alpha: 0.95, width: 1.25, dash: [] };
export const MINOR_LINE: GridLine = { stroke: "ghost", alpha: 0.55, width: 1, dash: [3, 5] };

/** How a canvas's grid looks (Home and Group differ in data, not in the loop). */
export interface GridStyle {
  labelKey: (dayIndex: number, hour: number) => string;
  labelText: (dayIndex: number, hour: number) => string;
  /** Null: no line (and no half tick) at this hour. */
  hourLine: (frame: PaintFrame, dayIndex: number, hour: number) => GridLine | null;
  dayBottomWidth: (dayIndex: number) => number;
  /** Home: the day stamp beside 00:00. */
  dayStamp?: (frame: PaintFrame, dayIndex: number, y: number) => void;
  /** Group: fill outside its 7-day workspace before the days. */
  beforeDays?: (frame: PaintFrame) => void;
}

export function paintGrid(
  frame: PaintFrame,
  days: GridDay[],
  style: GridStyle,
  slot: (key: string) => LoadInSlot,
) {
  for (const day of days) paintGridDay(frame, day, style, slot);
}

function paintGridDay(frame: PaintFrame, day: GridDay, style: GridStyle, slot: (key: string) => LoadInSlot) {
  const { ctx, c, cssW, dayH } = frame;
  ctx.fillStyle = c.surface;
  ctx.fillRect(AXIS_WIDTH, day.top, cssW - AXIS_WIDTH, dayH);

  ctx.save();
  ctx.font = canvasFont(13);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let hour = 0; hour <= 24; hour++) paintGridHour(frame, day, hour, style, slot);
  ctx.restore();

  // Day boundary at midnight (crosses the axis).
  ctx.strokeStyle = c.border;
  ctx.lineWidth = style.dayBottomWidth(day.index);
  ctx.globalAlpha = 0.88;
  ctx.beginPath();
  ctx.moveTo(0, day.top + dayH);
  ctx.lineTo(cssW, day.top + dayH);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function paintGridHour(
  frame: PaintFrame,
  day: GridDay,
  hour: number,
  style: GridStyle,
  slot: (key: string) => LoadInSlot,
) {
  const y = day.top + hour * frame.hourH;
  if (y < -24 || y > frame.cssH + 24) return;
  if (frame.showAxisText && hour < 24 && hour % frame.axisLabelStep === 0) {
    const li = slot(style.labelKey(day.index, hour));
    if (li.opacity > 0.01) paintHourLabel(frame, style.labelText(day.index, hour), y, hour % 6 === 0, li);
  }
  if (frame.showAxisText && hour === 0) style.dayStamp?.(frame, day.index, y);
  const line = style.hourLine(frame, day.index, hour);
  if (!line) return;
  strokeGridLine(frame, line, y);
  if (frame.halfTicks && hour < 24) paintHalfTick(frame, y + frame.hourH / 2);
}

function paintHourLabel(frame: PaintFrame, text: string, y: number, isMajor: boolean, li: LoadInSlot) {
  const { ctx, c } = frame;
  ctx.save();
  ctx.globalAlpha = li.opacity;
  ctx.fillStyle = isMajor ? c.text : c.muted;
  ctx.font = isMajor ? canvasFont(13, 700) : canvasFont(13);
  ctx.fillText(text, AXIS_WIDTH - 10, y + li.dy);
  ctx.restore();
}

function strokeGridLine(frame: PaintFrame, line: GridLine, y: number) {
  const { ctx } = frame;
  ctx.beginPath();
  ctx.strokeStyle = frame.c[line.stroke];
  ctx.globalAlpha = line.alpha;
  ctx.lineWidth = line.width;
  ctx.setLineDash(line.dash);
  ctx.moveTo(AXIS_WIDTH, y);
  ctx.lineTo(frame.cssW, y);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

function paintHalfTick(frame: PaintFrame, midY: number) {
  if (midY < -8 || midY > frame.cssH + 8) return;
  const { ctx } = frame;
  ctx.beginPath();
  ctx.strokeStyle = frame.c.ghost;
  ctx.globalAlpha = 0.35;
  ctx.setLineDash([2, 6]);
  ctx.moveTo(AXIS_WIDTH + 8, midY);
  ctx.lineTo(frame.cssW, midY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}

// ── Band bodies: junction bridges, activities, junction nodes ──────────────

/** What one painted activity looked like, for a canvas's own chrome on top (Home). */
export interface EntryGeom {
  spine: number;
  /** A turned Line's whole path in paint coordinates (V3.4 T62); absent when straight. */
  rail?: Pt[];
  x: number;
  drawY0: number;
  drawY1: number;
  isDot: boolean;
  omitStart: boolean;
  omitEnd: boolean;
}

/** Paint points a canvas may add to (Home: Doing chrome, plan wash, mini menu, future nodes). */
export interface BodyHooks<R> {
  /** Doing chrome drawn inside the block, replacing the plain Line. */
  blockDoing?: (frame: PaintFrame, entry: CanvasEntry<R>, selected: boolean) => PaintAoBlockOpts["paintDoing"];
  /** After the block, before its handles. */
  afterEntry?: (frame: PaintFrame, entry: CanvasEntry<R>, geom: EntryGeom) => void;
  /** Node as painted (Home washes future nodes). */
  nodeColours?: (node: JunctionNode, band: LaneBand<R>) => JunctionNode;
}

export interface BodyContext<R> {
  /** Lane per activity id in this band. */
  lanes: Map<number, number>;
  /** Where a row's stations are shown now (the motion core, V3.4 T62 A13); null: at their columns. */
  displayedX: (id: number) => ShownX;
  /** Station columns as shown (a sideways drop's before it is saved, V3.4 T62); default: stored. */
  columnsOf?: ColumnsOf<R>;
  joinScale: (node: JunctionNode) => number;
  softJoin: SoftJoinContext | null;
  selectedId: number | null;
  /** The selected row's station (V3.4 T65 Q2): only it wears the Red ring. */
  selectedStation?: "start" | "end" | "dot" | null;
  showHandles: (id: number) => boolean;
  /** Time stamp for absolute minutes (Home: wall clock; Group: relative). */
  stamp: (abs: number) => string;
  hooks: BodyHooks<R>;
}

export function paintBandBodies<R>(frame: PaintFrame, band: LaneBand<R>, bc: BodyContext<R>) {
  const { nodes, bridges } = bandJunctions(band, bc, frame.c.accent);
  const obstacles = labelObstacles(band, bc);

  // Bridges under nodes.
  for (const b of bridges) {
    paintJunctionBridge(frame.ctx, b.x0, b.x1, band.yAt(b.minutes), b.colour0, b.colour1);
  }
  for (const entry of band.entries) paintBandEntry(frame, band, entry, bc, nodes, obstacles);
  for (const node of nodes) {
    const scale = bc.joinScale(node);
    const shown = bc.hooks.nodeColours ? bc.hooks.nodeColours(node, band) : node;
    paintJunctionNode(frame.ctx, node.cx, band.yAt(node.minutes), shown, scale);
  }
}

/**
 * Junctions from the *full* spans relative to the band's midnight, so an overnight activity
 * never grows a fake endpoint at 00:00; nodes take the animated spine of the activity that
 * lives on their lane.
 */
function bandJunctions<R>(band: LaneBand<R>, bc: BodyContext<R>, accent: string) {
  const stations = new Map(band.entries.map((en) => [en.id, stationsOf(en, bc.lanes.get(en.id) ?? 0, bc.displayedX(en.id), bc.columnsOf?.(en))]));
  const spans = band.entries.map((en) => {
    const st = stations.get(en.id);
    return {
      id: en.id,
      start: en.startAbs - band.dayStartAbs,
      end: en.endAbs - band.dayStartAbs,
      colour: en.colour || accent,
      lane: st?.startCol ?? 0,
      endLane: st?.endCol,
    };
  });
  const layout = layoutJunctions(spans, (lane) => laneSpineX(lane), bc.softJoin);
  const nodes = layout.nodes.filter((n) => band.ownsJunction(n.minutes));
  const bridges = layout.bridges.filter((b) => band.ownsJunction(b.minutes));
  const endMinutes = new Map(spans.map((sp) => [sp.id, sp.end]));
  for (const node of nodes) {
    const atEnd = Math.abs((endMinutes.get(node.ownerId) ?? Number.NaN) - node.minutes) < JUNCTION_EPS;
    node.cx = stations.get(node.ownerId)?.xOf(node.lane, atEnd) ?? laneSpineX(node.lane);
  }
  for (const bridge of bridges) placeBridge(bridge, nodes);
  return { nodes, bridges };
}

function placeBridge(bridge: JunctionBridge, nodes: JunctionNode[]) {
  const xAt = (lane: number) =>
    nodes.find((n) => Math.abs(n.minutes - bridge.minutes) < JUNCTION_EPS && n.lane === lane)?.cx;
  const xA = xAt(bridge.lane0);
  const xB = xAt(bridge.lane1);
  if (xA != null && xB != null) {
    bridge.x0 = Math.min(xA, xB);
    bridge.x1 = Math.max(xA, xB);
  } else {
    bridge.x0 = laneSpineX(bridge.lane0);
    bridge.x1 = laneSpineX(bridge.lane1);
  }
}

function labelObstacles<R>(band: LaneBand<R>, bc: BodyContext<R>): LabelObstacle[] {
  return band.entries.map((en) => {
    const y0 = band.yAt(en.seg.startMinutes);
    const y1 = band.yAt(en.seg.endMinutes);
    const st = stationsOf(en, bc.lanes.get(en.id) ?? 0, bc.displayedX(en.id), bc.columnsOf?.(en));
    return {
      id: en.id,
      x: st.xOf(st.lane),
      y0: Math.min(y0, y1) - DOT_RADIUS,
      y1: Math.max(y0, y1) + DOT_RADIUS,
    };
  });
}

function paintBandEntry<R>(
  frame: PaintFrame,
  band: LaneBand<R>,
  en: CanvasEntry<R>,
  bc: BodyContext<R>,
  nodes: JunctionNode[],
  obstacles: LabelObstacle[],
) {
  const lane = bc.lanes.get(en.id);
  if (lane === undefined) return;
  const shown = bc.displayedX(en.id);
  const st = stationsOf(en, lane, shown, bc.columnsOf?.(en));
  const spine = st.xOf(st.lane);
  const x = spine - SPINE_X;
  const slide = shown?.labelX ?? 0; // out while its station menus show (V3.4 T65)
  const full = { start: en.startAbs - band.dayStartAbs, end: en.endAbs - band.dayStartAbs };
  const rail = railOf(band, en, st);
  const omit = rail
    ? junctionOmitFlags(en.id, full.start, full.end, nodes, rail[0].x, rail[rail.length - 1].x)
    : junctionOmitFlags(en.id, full.start, full.end, nodes, spine);
  const { drawY0, drawY1 } = stretchToJoins(band, en, full, omit, nodes);
  const labelSpine = labelSpineX(rail, spine, Math.min(drawY0, drawY1)) + slide;
  const isDot = en.seg.isDot;
  const selected = bc.selectedId === en.id;
  const fill = en.colour || frame.c.accent;
  const { c } = frame;
  paintAoBlock(frame.ctx, {
    x,
    y0: drawY0,
    y1: drawY1,
    isDot,
    fill,
    topic: en.topic,
    startLabel: bc.stamp(en.startAbs),
    endLabel: bc.stamp(en.endAbs),
    selected,
    selectedStation: selected ? bc.selectedStation : null,
    omitStartDisc: omit.omitStart,
    omitEndDisc: omit.omitEnd,
    openStart: en.seg.openTop,
    openEnd: en.seg.openBottom,
    labelMaxW: labelWidth(frame, en, labelSpine, drawY0, drawY1, obstacles),
    c: { select: c.select, text: c.text, muted: c.muted },
    paintDoing: bc.hooks.blockDoing?.(frame, en, selected),
    rail,
    ...(rail || slide ? { labelSpineX: labelSpine } : {}),
  });
  bc.hooks.afterEntry?.(frame, en, {
    spine,
    rail,
    x,
    drawY0,
    drawY1,
    isDot,
    omitStart: omit.omitStart,
    omitEnd: omit.omitEnd,
  });
  if (bc.showHandles(en.id)) paintHandles(frame.ctx, { x, y0: drawY0, isDot, fill });
}

/** While soft-joining, stretch the stroke to the join anchor so the line meets the big ring. */
function stretchToJoins<R>(
  band: LaneBand<R>,
  en: CanvasEntry<R>,
  full: { start: number; end: number },
  omit: { omitStart: boolean; omitEnd: boolean },
  nodes: JunctionNode[],
) {
  let drawY0 = band.yAt(en.seg.startMinutes);
  let drawY1 = band.yAt(en.seg.endMinutes);
  if (!omit.omitStart && !omit.omitEnd) return { drawY0, drawY1 };
  const near = (n: JunctionNode, m: number) => Math.abs(n.minutes - m) <= JOIN_TOLERANCE_MINUTES + 1;
  for (const n of nodes) {
    if (!n.localIds.has(en.id)) continue;
    if (omit.omitStart && near(n, full.start)) drawY0 = band.yAt(n.minutes);
    if (omit.omitEnd && near(n, full.end)) drawY1 = band.yAt(n.minutes);
  }
  return { drawY0, drawY1 };
}

/** Label room beside the spine; a split activity is labelled once, on its longer segment. */
function labelWidth<R>(
  frame: PaintFrame,
  en: CanvasEntry<R>,
  spine: number,
  drawY0: number,
  drawY1: number,
  obstacles: LabelObstacle[],
) {
  if (!en.seg.labelled) return 0;
  const isDot = en.seg.isDot;
  return maxLabelWidth({
    labelX: spine + DOT_RADIUS + 8,
    bandY0: isDot ? drawY0 - 14 : Math.min(drawY0, drawY1) - 2,
    bandY1: isDot ? drawY0 + 14 : Math.min(drawY0, drawY1) + 40,
    canvasRight: frame.cssW,
    obstacles,
    selfId: en.id,
  });
}

// ── Live chrome: draw ghost, manip indicator, precision (absolute minutes, may cross midnight) ──

/** A time label in a rounded pill beside the spine, kept inside the canvas. */
function paintTimePill(frame: PaintFrame, label: string, anchorX: number, y: number, colour: string) {
  const { ctx, c } = frame;
  ctx.font = canvasFont(11, 700);
  const w = ctx.measureText(label).width;
  const x = Math.min(frame.cssW - w - 16, anchorX);
  drawRoundedRect(ctx, x, y - 10, w + 10, 18, 3);
  ctx.fillStyle = colour;
  ctx.globalAlpha = 0.92;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = c.surface;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + (w + 10) / 2, y);
}

/** The ghost of a Line / Dot being drawn, with its time snapped to `step` minutes (the zoom's unit). */
export function paintDrawGhost(
  frame: PaintFrame,
  preview: DrawPreview,
  stamp: (abs: number) => string,
  step: number,
) {
  const { c } = frame;
  const spineX = clampGhostSpineX(preview.spineX, frame.cssW);
  const a = Math.min(preview.startAbs, preview.endAbs);
  const b = Math.max(preview.startAbs, preview.endAbs);
  const y0 = frame.yView(a);
  const y1 = frame.yView(b);
  const isDot = b - a < 0.01;
  paintAoBlock(frame.ctx, {
    x: spineX - SPINE_X,
    y0,
    y1: isDot ? y0 : y1,
    isDot,
    fill: c.preview,
    topic: "untitled",
    startLabel: stamp(a),
    endLabel: stamp(b),
    selected: false,
    ghost: true,
    labelMaxW: 120,
    c: { select: c.select, text: c.text, muted: c.muted },
  });
  const snapA = stamp(snapAbsMinutes(a, step));
  const label = isDot ? snapA : `${snapA} – ${stamp(snapAbsMinutes(b, step))}`;
  paintTimePill(frame, label, spineX + DOT_RADIUS + 10, isDot ? y0 : (y0 + y1) / 2, c.preview);
}

/** Snapped time beside an activity being moved or resized (`spineX`: its animated spine; `step`: the zoom's unit). */
export function paintManipIndicator(
  frame: PaintFrame,
  m: ManipState,
  spineX: number,
  stamp: (abs: number) => string,
  step: number,
) {
  const start = stamp(snapAbsMinutes(m.previewStartAbs, step));
  const end = stamp(snapAbsMinutes(m.previewEndAbs, step));
  let abs = (m.previewStartAbs + m.previewEndAbs) / 2;
  let label = `${start} – ${end}`;
  if (m.mode === "resize-start" || m.mode === "dot") {
    abs = m.previewStartAbs;
    label = start;
  } else if (m.mode === "resize-end") {
    abs = m.previewEndAbs;
    label = end;
  }
  paintTimePill(frame, label, spineX + DOT_RADIUS + 10, frame.yView(abs), frame.c.accent);
}

/** Precision placement: the committed start, the held ghost and the line between them. */
export function paintPrecision(
  frame: PaintFrame,
  p: PrecisionState,
  pointerX: number | null,
  stamp: (abs: number) => string,
) {
  const ghostX = clampGhostSpineX(
    pointerX ?? p.startSpineX ?? AXIS_WIDTH + BLOCK_INSET + LANE0_GUTTER + SPINE_X,
    frame.cssW,
  );
  const startX = clampGhostSpineX(p.startSpineX ?? ghostX, frame.cssW);
  if (p.startAbs != null && (p.phase === "start_committed" || p.phase === "holding_end")) {
    paintPrecisionStart(frame, startX, p.startAbs, stamp);
  }
  if (p.ghostAbs != null && (p.phase === "holding_start" || p.phase === "holding_end")) {
    const startAbs = p.phase === "holding_end" ? p.startAbs : null;
    paintPrecisionGhost(frame, ghostX, p.ghostAbs, startX, startAbs, stamp);
  }
}

function paintPrecisionStart(frame: PaintFrame, x: number, abs: number, stamp: (abs: number) => string) {
  const { ctx, c } = frame;
  const y = frame.yView(abs);
  ctx.beginPath();
  ctx.fillStyle = c.preview;
  ctx.arc(x, y, DOT_RADIUS + 1, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = c.surface;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = c.preview;
  ctx.font = canvasFont(11, 700);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(`Start ${stamp(abs)}`, x + DOT_RADIUS + 10, y);
}

function paintPrecisionGhost(
  frame: PaintFrame,
  x: number,
  abs: number,
  startX: number,
  startAbs: number | null,
  stamp: (abs: number) => string,
) {
  const { ctx, c } = frame;
  const y = frame.yView(abs);
  if (startAbs != null) {
    ctx.beginPath();
    ctx.strokeStyle = c.preview;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    ctx.moveTo(startX, frame.yView(startAbs));
    ctx.lineTo(x, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }
  ctx.beginPath();
  ctx.fillStyle = c.preview;
  ctx.globalAlpha = 0.75;
  ctx.arc(x, y, DOT_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.strokeStyle = c.surface;
  ctx.lineWidth = 2;
  ctx.stroke();
  const label = stamp(abs);
  ctx.font = canvasFont(11, 700);
  const w = ctx.measureText(label).width;
  drawRoundedRect(ctx, x + DOT_RADIUS + 8, y - 10, w + 10, 18, 3);
  ctx.fillStyle = c.preview;
  ctx.fill();
  ctx.fillStyle = c.surface;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, x + DOT_RADIUS + 8 + (w + 10) / 2, y);
}

export function paintAxisBorder(frame: PaintFrame) {
  const { ctx } = frame;
  ctx.strokeStyle = frame.c.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(AXIS_WIDTH + 0.5, 0);
  ctx.lineTo(AXIS_WIDTH + 0.5, frame.cssH);
  ctx.stroke();
}

const PRECISION_CUE: Record<Exclude<PrecisionPhase, "idle">, string> = {
  holding_start: "Precision · placing start — release to commit · Esc cancel",
  start_committed: "Precision · click-hold to place end · Esc cancel",
  holding_end: "Precision · placing end — release to save · Esc cancel",
};

/** Status cue at the top of the canvas while Precision placement is in progress. */
export function paintPrecisionCue(frame: PaintFrame, phase: Exclude<PrecisionPhase, "idle">) {
  const { ctx, c } = frame;
  const cue = PRECISION_CUE[phase];
  ctx.font = canvasFont(11, 700);
  const w = ctx.measureText(cue).width;
  const x = AXIS_WIDTH + 12;
  const y = 10;
  drawRoundedRect(ctx, x, y, w + 16, 22, 4);
  ctx.fillStyle = c.preview;
  ctx.globalAlpha = 0.92;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = c.surface;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(cue, x + 8, y + 11);
}
