// Canvas paint passes shared by Home and Group (V3.3 T41). Each pass is pure: it draws one job
// from a PaintFrame; the canvas shell calls them in a fixed order, so pixels match the old paint().
import {
  JOIN_TOLERANCE_MINUTES,
  JUNCTION_EPS,
  junctionOmitFlags,
  layoutJunctions,
  type JunctionNode,
  type SoftJoinContext,
} from "../junctionLayout";
import { maxLabelWidth, type LabelObstacle } from "../labelLayout";
import { stretchOf, xAtY, type Pt } from "../linePath";
import { labelSpineX, railOf, stationsOf, type ColumnsOf, type ShownX, type Stations } from "./stations";
import { crossingMarks, slotsOf, stationMarks, stationShapes, type BandRun, type BandStation, type DrawnLine, type StationShape } from "./stationLooks";
import { EDGE_W, paintAlong, paintCapsule, paintInsetStop, paintJunctionModeRing, paintShapeSelection, paintSmallRing } from "./paintStops";
import { paintStationRing } from "./paintStation";
import { durationText, labelHeight, paintLabel, ROW_PX, stackLabels, twoRows, type LabelPaint, type LabelRow, type LabelSlot } from "./labelPass";
import type { GridDay, LoadInSlot } from "./axisLoadIn";
import type { CanvasEntry, LaneBand } from "./bands";
import { snapAbsMinutes } from "./clock";
import type { CanvasColours } from "./colours";
import { drawRoundedRect } from "./draw";
import { canvasFont } from "./font";
import { clampGhostSpineX, laneSpineX } from "./laneGeometry";
import { AXIS_WIDTH, BLOCK_INSET, DOT_RADIUS, LANE0_GUTTER, LANE_COL_W, LANE_GAP, SPINE_X } from "./metrics";
import { paintAoBlock, type PaintAoBlockOpts } from "./paintBlock";
import { paintHandles } from "./paintHandles";
import { paintJunctionNode } from "./paintJunction";
import { paintPresence, type PresenceLook } from "./presencePaint";
import { bendAbs } from "../stationMoves";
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

// ── Band bodies: activities, then junction nodes ──────────────────────────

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
  /** Junction mode's point (absolute minutes, column): its junction wears a second Red ring (T65 Q36). */
  junctionMode?: { abs: number; col: number } | null;
  showHandles: (id: number) => boolean;
  /** Time stamp for absolute minutes (Home: wall clock; Group: relative). */
  stamp: (abs: number) => string;
  hooks: BodyHooks<R>;
  /** The activity under the pointer: its label opens (V3.4 T69 Q56). */
  hoveredId?: number | null;
  /** How far a label is open (0 closed … 1 open), heading for `open`; absent: at once. */
  labelOpen?: (id: number, open: boolean) => number;
  /** A row held, settling or easing: it wears no marks and makes none until it rests (V3.4 T65 Q92). */
  moving?: (id: number) => boolean;
  /** After the Lines, before the marks and stations: the join picker's ghosts, under every station (V3.4 T65). */
  afterLines?: (frame: PaintFrame) => void;
  /** A row entering (V3.4 T70): its progress 0 … 1, painted by the presence look, not the band's; null: at rest. */
  presence?: (id: number) => number | null;
  /** Every row's look as painted this frame, kept so it can leave once its store has dropped it (T70). */
  onLook?: (look: PresenceLook) => void;
}

/**
 * One band's bodies (V3.4 T69): the Lines in crossing order (a bending Line under a straight one, the
 * later start under; Q42), each crossing with the top Line's Paper edges and the under Line's mark
 * (Q43, Q49); then the marks stations make on the Lines under them (Q48); then the stations: rings,
 * inset stops, small Dots and capsules (Q23–Q32), so a station always shows (Q28); then the labels.
 */
export function paintBandBodies<R>(frame: PaintFrame, whole: LaneBand<R>, bc: BodyContext<R>) {
  // Rows entering are left out of the band (its junctions, marks and stations), drawn by their look (T70).
  const progress = new Map(whole.entries.map((en) => [en.id, bc.presence?.(en.id) ?? null]));
  const entering = whole.entries.filter((en) => progress.get(en.id) != null);
  const band = entering.length === 0 ? whole : { ...whole, entries: whole.entries.filter((en) => progress.get(en.id) == null) };
  const all = bandJunctions(band, bc, frame.c.accent);
  const nodes = all.filter((n) => band.ownsJunction(n.minutes));
  const obstacles = labelObstacles(whole, bc);
  const places = band.entries.map((en) => placeOf(band, en, bc, nodes)).filter((p): p is EntryPlace<R> => p != null);
  // Every junction groups its stations (no mark between joined ones); a band draws only its own.
  const shapes = stationShapes(
    places.flatMap((p) => bandStations(frame, band, p, bc)),
    places.flatMap((p) => bandRuns(band, p)),
    all,
  ).filter((shape) => !shape.node || band.ownsJunction(shape.node.minutes));
  const drawnBy = shapeOwners(shapes);
  const order = paintOrder(places);
  // Marks and crossing edges only between Lines at rest: none flash while a row moves (T65 Q92).
  const still = (id: number) => !bc.moving?.(id);
  const lines: DrawnLine[] = order.filter((p) => !p.en.seg.isDot && still(p.en.id)).map((p) => ({ id: p.en.id, pts: p.pts }));
  const crossing = crossingMarks(lines);
  for (const place of order) {
    for (const edge of crossing.edges.get(place.en.id) ?? []) paintAlong(frame.ctx, edge, EDGE_W);
    paintBandEntry(frame, place, bc, drawnBy.get(place.en.id));
    for (const m of crossing.marks) if (m.id === place.en.id) paintAlong(frame.ctx, stretchOf(place.pts, m.at - m.half, m.at + m.half), 2);
  }
  bc.afterLines?.(frame);
  const covered = new Set<StationShape>();
  for (const m of stationMarks(lines, shapes.filter((sh) => [...sh.ids].every(still)))) {
    const line = lines.find((l) => l.id === m.id);
    if (line) paintAlong(frame.ctx, stretchOf(line.pts, m.at - m.half, m.at + m.half), 2);
    covered.add(m.shape);
  }
  // Junctions last, on top of single stations, as before T69 (rings overlap when zoomed out).
  for (const shape of [...shapes.filter((sh) => !sh.node), ...shapes.filter((sh) => sh.node)]) {
    paintShape(frame, band, bc, shape, covered.has(shape));
  }
  const comers = entering.map((en) => placeOf(whole, en, bc, nodes)).filter((p): p is EntryPlace<R> => p != null);
  const labels = paintLabels(frame, [...places, ...comers], bc, obstacles, (id) => progress.get(id) == null);
  keepLooks(frame, [...places, ...comers], labels, progress, bc);
}

/** Each row's look kept (T70), and the entering ones drawn by it, over the band. */
function keepLooks<R>(frame: PaintFrame, places: EntryPlace<R>[], labels: Map<number, LabelPaint>, progress: Map<number, number | null>, bc: BodyContext<R>) {
  for (const p of places) {
    const look: PresenceLook = { id: p.en.id, pts: p.pts, colour: p.en.colour || frame.c.accent, isDot: p.en.seg.isDot, label: labels.get(p.en.id) ?? null, top: frame.top };
    bc.onLook?.(look);
    const at = progress.get(p.en.id);
    if (at != null) paintPresence(frame.ctx, look, at);
  }
}

/** The room a closed label needs to show its times row, px (as before T69). */
const TIMES_MIN_ROOM = 40;

/** A label's rows closed (Q58): a Dot its topic; a Line its topic from 18px tall, its times from 34px. */
function closedRows<R>(p: EntryPlace<R>, bc: BodyContext<R>): LabelRow[] {
  const { en } = p;
  const topic = { text: en.topic, bold: true };
  if (en.seg.isDot) return [topic];
  const h = Math.max(6, Math.abs(p.drawY1 - p.drawY0));
  if (h < 18) return [];
  if (h < 34) return [topic];
  return [topic, { text: timesText(en, bc), bold: false }];
}

const timesText = <R>(en: CanvasEntry<R>, bc: BodyContext<R>) => `${bc.stamp(en.startAbs).slice(0, 5)} – ${bc.stamp(en.endAbs).slice(0, 5)}`;

/** A label's rows open (Q58): its topic whole, its times and its duration; a Dot its topic. */
function openRows<R>(en: CanvasEntry<R>, bc: BodyContext<R>): LabelRow[] {
  const topic = { text: en.topic, bold: true };
  if (en.seg.isDot) return [topic];
  return [topic, { text: timesText(en, bc), bold: false }, { text: durationText(en.endAbs - en.startAbs), bold: false }];
}

/** The column a label belongs to: its start's, or its end's on a later day. */
const labelCol = <R>(p: EntryPlace<R>) => (p.en.seg.openTop ? p.st.endCol : p.st.startCol);

/**
 * Where a label starts (Q10): 16px right of the furthest right a Line of its own column runs between
 * the label's top and bottom (its own path included), plus the menus' slide.
 */
function labelLeftX<R>(p: EntryPlace<R>, places: EntryPlace<R>[], top: number, bottom: number): number {
  const col = labelCol(p);
  const left = laneSpineX(col) - SPINE_X - LANE_GAP;
  const right = laneSpineX(col) - SPINE_X + LANE_COL_W;
  let x = p.labelSpine - p.slide;
  for (const q of places) {
    if (q === p) continue;
    const from = Math.max(top, q.pts[0].y);
    const to = Math.min(bottom, q.pts[q.pts.length - 1].y);
    for (let y = from; y <= to + 0.01; y += 4) {
      const qx = q.rail ? xAtY(q.rail, y) : q.spine;
      if (qx > left && qx < right) x = Math.max(x, qx);
    }
  }
  return x + p.slide + DOT_RADIUS + 8;
}

/** A label wanted closed: its rows (wrapped when two rows hold the topic, Q56) and where it would sit. */
function wantedLabel<R>(
  p: EntryPlace<R>,
  places: EntryPlace<R>[],
  bc: BodyContext<R>,
  roomAt: (p: EntryPlace<R>, x: number, y: number, rows: number) => number,
  boldWidth: (text: string) => number,
): { p: EntryPlace<R>; rows: LabelRow[]; slot: LabelSlot } | null {
  let rows = closedRows(p, bc);
  if (!p.en.seg.labelled || rows.length === 0) return null;
  const top = Math.min(p.drawY0, p.drawY1);
  const y = p.en.seg.isDot ? p.drawY0 : top + Math.min(ROW_PX, Math.abs(p.drawY1 - p.drawY0) / 2);
  const x = labelLeftX(p, places, y - 8, y - 8 + labelHeight(rows.length));
  const room = roomAt(p, x, y, rows.length);
  if (room <= TIMES_MIN_ROOM) rows = rows.slice(0, 1); // too narrow for the times: they show open
  const two = boldWidth(rows[0].text) > room ? twoRows(rows[0].text, room, boldWidth) : null;
  if (two) rows = [{ text: two[0], bold: true }, { text: two[1], bold: true }, ...rows.slice(1)];
  const slot = p.en.seg.openTop ? p.st.endSlot : p.st.startSlot;
  return { p, rows, slot: { id: p.en.id, col: labelCol(p), start: p.en.startAbs, slot, y, rows: rows.length } };
}

/**
 * The label pass (V3.4 T69): after every Line and station, so none covers a label. Stacked per
 * column (Q50, Q51), wrapped or cut (Q56); the open ones last, over the rest (Q58).
 */
function paintLabels<R>(
  frame: PaintFrame,
  places: EntryPlace<R>[],
  bc: BodyContext<R>,
  obstacles: LabelObstacle[],
  painted: (id: number) => boolean,
): Map<number, LabelPaint> {
  const { ctx, c } = frame;
  const boldWidth = (text: string) => {
    ctx.font = canvasFont(13, 700);
    return ctx.measureText(text).width;
  };
  const roomAt = (p: EntryPlace<R>, x: number, y: number, rows: number) =>
    maxLabelWidth({ labelX: x, bandY0: y - 8, bandY1: y - 8 + labelHeight(rows), canvasRight: frame.cssW, obstacles, selfId: p.en.id });
  const wanted = places.map((p) => wantedLabel(p, places, bc, roomAt, boldWidth)).filter((w) => w != null);
  const placed = stackLabels(wanted.map((w) => w.slot));
  const late: LabelPaint[] = [];
  const out = new Map<number, LabelPaint>();
  for (const { p, rows } of wanted) {
    const at = placed.get(p.en.id);
    if (!at) continue;
    const x = labelLeftX(p, places, at.y - 8, at.y - 8 + labelHeight(rows.length));
    const open = bc.labelOpen?.(p.en.id, p.en.id === bc.hoveredId || p.en.id === bc.selectedId) ?? 0;
    const label: LabelPaint = {
      x,
      y: at.y,
      room: roomAt(p, x, at.y, rows.length),
      rows,
      full: openRows(p.en, bc),
      open,
      dot: at.stacked ? p.en.colour || c.accent : null,
      colours: { text: c.text, muted: c.muted },
    };
    out.set(p.en.id, label);
    if (!painted(p.en.id)) continue; // an entering row's label fades in with it (T70)
    if (open > 0) late.push(label);
    else paintLabel(ctx, label);
  }
  for (const label of late) paintLabel(ctx, label);
  return out;
}

/** One entry's geometry this frame: its stations, path and the ends it draws (as before T69). */
interface EntryPlace<R> {
  en: CanvasEntry<R>;
  st: Stations;
  spine: number;
  rail?: Pt[];
  omit: { omitStart: boolean; omitEnd: boolean };
  drawY0: number;
  drawY1: number;
  labelSpine: number;
  slide: number;
  /** Its path in paint coordinates: the turned path, or its spine from top to bottom. */
  pts: Pt[];
}

function placeOf<R>(band: LaneBand<R>, en: CanvasEntry<R>, bc: BodyContext<R>, nodes: JunctionNode[]): EntryPlace<R> | null {
  const lane = bc.lanes.get(en.id);
  if (lane === undefined) return null;
  const shown = bc.displayedX(en.id);
  const st = stationsOf(en, lane, shown, bc.columnsOf?.(en));
  const spine = st.xOf(st.lane);
  const slide = shown?.labelX ?? 0; // out while its station menus show (V3.4 T65)
  const full = { start: en.startAbs - band.dayStartAbs, end: en.endAbs - band.dayStartAbs };
  const rail = railOf(band, en, st);
  const omit = rail
    ? junctionOmitFlags(en.id, full.start, full.end, nodes, rail[0].x, rail[rail.length - 1].x)
    : junctionOmitFlags(en.id, full.start, full.end, nodes, spine);
  const { drawY0, drawY1 } = stretchToJoins(band, en, full, omit, nodes);
  const labelSpine = labelSpineX(rail, spine, Math.min(drawY0, drawY1)) + slide;
  const pts = rail ?? [
    { x: spine, y: Math.min(drawY0, drawY1) },
    { x: spine, y: Math.max(drawY0, drawY1) },
  ];
  return { en, st, spine, ...(rail ? { rail } : {}), omit, drawY0, drawY1, labelSpine, slide, pts };
}

/** Bending Lines first, the later start first; then the rest as they come (Q42). */
function paintOrder<R>(places: EntryPlace<R>[]): EntryPlace<R>[] {
  const bends = (p: EntryPlace<R>) => !p.en.seg.isDot && Math.abs(p.pts[0].x - p.pts[p.pts.length - 1].x) > 0.5;
  return [...places.filter(bends).sort((a, b) => b.en.startAbs - a.en.startAbs), ...places.filter((p) => !bends(p))];
}

/** The entry's stations in this band: a Dot one; a Line its start and end, unless it runs past the band (or a Doing's end, its arrowhead). */
function bandStations<R>(frame: PaintFrame, band: LaneBand<R>, p: EntryPlace<R>, bc: BodyContext<R>): BandStation[] {
  const { en, st } = p;
  const colour = en.colour || frame.c.accent;
  const y0 = band.yAt(en.seg.startMinutes);
  const y1 = band.yAt(en.seg.endMinutes);
  const at = (y: number) => (p.rail ? xAtY(p.rail, y) : p.spine);
  const base = { id: en.id, colour };
  if (en.seg.isDot) return [{ ...base, key: "dot", minutes: en.startAbs - band.dayStartAbs, col: st.startCol, slot: st.startSlot, x: p.spine, y: y0 }];
  const out: BandStation[] = [];
  if (!en.seg.openTop) out.push({ ...base, key: "start", minutes: en.startAbs - band.dayStartAbs, col: st.startCol, slot: st.startSlot, x: at(y0), y: y0 });
  const doing = bc.hooks.blockDoing?.(frame, en, false) != null;
  if (!en.seg.openBottom && !doing) out.push({ ...base, key: "end", minutes: en.endAbs - band.dayStartAbs, col: st.endCol, slot: st.endSlot, x: at(y1), y: y1 });
  return out;
}

/** The columns an entry's Line runs in over the band (a turned one: two, split at the bend). */
function bandRuns<R>(band: LaneBand<R>, p: EntryPlace<R>): BandRun[] {
  const { en, st } = p;
  const start = en.startAbs - band.dayStartAbs;
  const end = en.endAbs - band.dayStartAbs;
  if (en.seg.isDot) return [];
  if (st.startCol === st.endCol) return [{ id: en.id, col: st.startCol, start, end }];
  const bend = bendAbs({ startAbs: start, endAbs: end, turnMin: en.turnMin });
  return [
    { id: en.id, col: st.startCol, start, end: bend },
    { id: en.id, col: st.endCol, start: bend, end },
  ];
}

/** Per entry, the stations a shape draws instead of its block: its disc and Red ring stay out. */
function shapeOwners(shapes: StationShape[]): Map<number, { start: boolean; end: boolean }> {
  const out = new Map<number, { start: boolean; end: boolean }>();
  for (const shape of shapes) {
    if (shape.look === "ring") continue;
    for (const s of shape.members) {
      const own = out.get(s.id) ?? { start: false, end: false };
      if (s.key !== "end") own.start = true;
      if (s.key !== "start") own.end = true;
      out.set(s.id, own);
    }
  }
  return out;
}

/** A shape's colours as painted (Home washes the future, `nodeColours`), one per member. */
function shapeColours<R>(band: LaneBand<R>, bc: BodyContext<R>, shape: StationShape): string[] {
  const m = shape.members;
  const asNode: JunctionNode = {
    minutes: m[0].minutes,
    cx: shape.x0,
    lane: m[0].col,
    ownerId: m[0].id,
    localIds: shape.ids,
    segments: m.map((s) => ({ colour: s.colour, id: s.id, role: s.key })),
    joiningActive: false,
  };
  const shown = bc.hooks.nodeColours ? bc.hooks.nodeColours(asNode, band) : asNode;
  return shown.segments.map((seg) => seg.colour);
}

/** The selected station in a shape, if any. */
function selectedIn<R>(bc: BodyContext<R>, shape: StationShape): BandStation | undefined {
  return shape.members.find(
    (s) => s.id === bc.selectedId && (bc.selectedStation == null || s.key === bc.selectedStation || s.key === "dot"),
  );
}

/** The shape is the junction in junction mode (T65 Q36, Q87). */
function inJunctionMode<R>(band: LaneBand<R>, bc: BodyContext<R>, shape: StationShape): boolean {
  const p = bc.junctionMode;
  return !!p && shape.ids.size > 1 && shape.members.some((s) => Math.abs(s.minutes + band.dayStartAbs - p.abs) < 0.01 && s.col === p.col);
}

/** One shape: a junction's ring as before; a ring a mark ran under, drawn again on top; a stop, small Dot or capsule. */
function paintShape<R>(frame: PaintFrame, band: LaneBand<R>, bc: BodyContext<R>, shape: StationShape, covered: boolean) {
  paintShapeLook(frame, band, bc, shape, covered);
  if (shape.aim) {
    // The join aimed at one station of a junction: its ring grows there (V3.4 T65 Q110).
    const shown = bc.hooks.nodeColours ? bc.hooks.nodeColours(shape.aim.node, band) : shape.aim.node;
    paintJunctionNode(frame.ctx, shape.aim.x, shape.aim.y, shown, bc.joinScale(shape.aim.node));
  }
  if (inJunctionMode(band, bc, shape)) paintJunctionModeRing(frame.ctx, shape, frame.c.select);
}

/** A ring: a junction's (a drag aiming into it keeps its size, only the aimed station's ring grows, Q110), or one a mark ran under, again. */
function paintRingLook<R>(frame: PaintFrame, band: LaneBand<R>, bc: BodyContext<R>, shape: StationShape, covered: boolean) {
  const { ctx, c } = frame;
  if (shape.node) {
    const shown = bc.hooks.nodeColours ? bc.hooks.nodeColours(shape.node, band) : shape.node;
    paintJunctionNode(ctx, shape.x0, band.yAt(shape.node.minutes), shown, shape.aim ? 1 : bc.joinScale(shape.node));
  } else if (covered) {
    paintStationRing(ctx, shape.x0, shape.y, shapeColours(band, bc, shape)[0], 1);
    if (selectedIn(bc, shape)) paintSelectRingAt(ctx, shape.x0, shape.y, c.select);
  }
}

function paintShapeLook<R>(frame: PaintFrame, band: LaneBand<R>, bc: BodyContext<R>, shape: StationShape, covered: boolean) {
  const { ctx, c } = frame;
  if (shape.look === "ring") {
    paintRingLook(frame, band, bc, shape, covered);
    return;
  }
  const colours = shapeColours(band, bc, shape);
  if (shape.look === "capsule") {
    const dots = shape.members.map((s, i) => ({ x: s.x, slot: s.slot, colour: colours[i] }));
    paintCapsule(ctx, shape, slotsOf(dots).map((g) => ({ x: g[0].x, colours: g.map((d) => d.colour) })), c.text);
  } else if (shape.look === "small") {
    paintSmallRing(ctx, shape.x0, shape.y, colours[0]);
  } else {
    paintInsetStop(ctx, shape.x0, shape.y, colours[0], colours[colours.length - 1]);
  }
  const sel = selectedIn(bc, shape);
  if (sel) paintShapeSelection(ctx, shape, sel.x, c.select);
}

/** Today's Red selection ring round a station. */
function paintSelectRingAt(ctx: CanvasRenderingContext2D, x: number, y: number, colour: string) {
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, DOT_RADIUS + 3.5, 0, Math.PI * 2);
  ctx.stroke();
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
      startSlot: st?.startSlot,
      endSlot: st?.endSlot,
    };
  });
  const nodes = layoutJunctions(spans, (lane) => laneSpineX(lane), bc.softJoin).nodes;
  const endMinutes = new Map(spans.map((sp) => [sp.id, sp.end]));
  for (const node of nodes) {
    const atEnd = Math.abs((endMinutes.get(node.ownerId) ?? Number.NaN) - node.minutes) < JUNCTION_EPS;
    node.cx = stations.get(node.ownerId)?.xOf(node.lane, atEnd) ?? laneSpineX(node.lane);
  }
  return nodes;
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
  place: EntryPlace<R>,
  bc: BodyContext<R>,
  byShape: { start: boolean; end: boolean } | undefined,
) {
  const { en, spine, rail, drawY0, drawY1 } = place;
  const omit = {
    omitStart: place.omit.omitStart || !!byShape?.start,
    omitEnd: place.omit.omitEnd || !!byShape?.end,
  };
  const x = spine - SPINE_X;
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
    hideSelect: byShape,
    openStart: en.seg.openTop,
    openEnd: en.seg.openBottom,
    labelMaxW: 0, // labels are their own pass, after the stations (V3.4 T69)
    c: { select: c.select, text: c.text, muted: c.muted },
    paintDoing: bc.hooks.blockDoing?.(frame, en, selected),
    rail,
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
