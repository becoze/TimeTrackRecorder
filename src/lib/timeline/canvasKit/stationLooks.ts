// The stations of one band as the canvas draws them (V3.4 T69): a station alone in its column at its
// minute keeps its ring (Q38); in a shared column it is an inset stop, a Dot a small ring (Q23, Q31);
// joined stations in different slots are one capsule (Q24), each slot's stations stacked in it, the
// ending one on top (Q67, picked 2026-12-03: (f) stacked dots). And the marks: wherever something of
// another activity covers a Line's centre line, centred on the contact (Q48), crossings included
// (Q42, Q43, Q49). Plain geometry; the paint pass draws it.
import { JOIN_TOLERANCE_MINUTES, JUNCTION_EPS, type JunctionNode } from "../junctionLayout";
import { crossingsOf, nearestOnPath, stretchOf, type Pt } from "../linePath";
import { DOT_RADIUS, LINE_STROKE_W, RING_STROKE_W } from "./metrics";

export type StationLook = "ring" | "stop" | "small" | "capsule";

/** One station in a band: its activity, which station, its minute (band minutes), column, stored slot and place drawn. */
export interface BandStation {
  id: number;
  key: "start" | "end" | "dot";
  minutes: number;
  col: number;
  slot: number;
  x: number;
  y: number;
  colour: string;
}

/** A part of a Line in a band (band minutes) and the column it runs in. */
export interface BandRun {
  id: number;
  col: number;
  start: number;
  end: number;
}

/** A station, or a junction's stations, as drawn. */
export interface StationShape {
  look: StationLook;
  /** A capsule's two end centres; one point otherwise. */
  x0: number;
  x1: number;
  y: number;
  /** How far it reaches from its centre line, px. */
  r: number;
  /** How far it reaches above and below its centre line, px: `r`, or more for a capsule stacking dots. */
  h: number;
  /** Its stations, the ending one first (Q38: ending colour on top). */
  members: BandStation[];
  ids: Set<number>;
  /** The junction it draws, when it is one. */
  node: JunctionNode | null;
  /** While a drag aims at one of its stations: the growing join ring there (V3.4 T65 Q110). */
  aim?: { x: number; y: number; node: JunctionNode };
}

/** Today's ring, outer edge. */
export const RING_R = DOT_RADIUS + RING_STROKE_W / 2;
/** An inset stop or a small Dot: a Line's half width. */
export const STOP_R = LINE_STROKE_W / 2;
/** A capsule's dots (Q67 f): their radius, and the step between dots stacked in one slot, px. */
export const CAPSULE_DOT_R = 3.5;
export const STACK_STEP = 2 * CAPSULE_DOT_R + 1.5;
/** A capsule outline's corner radius, px: a ring's path. */
export const CAPSULE_CORNER = DOT_RADIUS - RING_STROKE_W / 2;

/** Stations (or anything with a stored `slot`) by slot, left to right, each slot's in the order given. */
export function slotsOf<T extends { slot: number }>(items: T[]): T[][] {
  const slots: T[][] = [];
  for (const it of items) {
    const slot = slots.find((g) => g[0].slot === it.slot);
    if (slot) slot.push(it);
    else slots.push([it]);
  }
  return slots.sort((a, b) => a[0].slot - b[0].slot);
}

/** A capsule's reach above and below its centre line when a slot stacks `most` dots (Q67 f). */
export function capsuleReach(most: number): number {
  const half = Math.max(CAPSULE_CORNER, ((most - 1) * STACK_STEP) / 2 + CAPSULE_DOT_R + 2.5);
  return RING_R + half - CAPSULE_CORNER;
}

const ENDING: Record<BandStation["key"], number> = { end: 2, dot: 1, start: 0 };
const ending = (s: BandStation) => ENDING[s.key];

/** Another activity's Line runs through this station's column at its minute (Q30). */
function runOver(runs: BandRun[], s: BandStation): boolean {
  return runs.some((r) => r.id !== s.id && r.col === s.col && r.start < s.minutes - JUNCTION_EPS && s.minutes + JUNCTION_EPS < r.end);
}

/** A junction's stations: each member's station nearest the junction's minute, in its column. */
function nodeMembers(node: JunctionNode, stations: BandStation[]): BandStation[] {
  const out: BandStation[] = [];
  for (const id of node.localIds) {
    const near = stations
      .filter((s) => s.id === id && s.col === node.lane && Math.abs(s.minutes - node.minutes) <= JOIN_TOLERANCE_MINUTES + JUNCTION_EPS)
      .sort((a, b) => Math.abs(a.minutes - node.minutes) - Math.abs(b.minutes - node.minutes))[0];
    if (near) out.push(near);
  }
  return out;
}

/**
 * A join being aimed (T62 B8; V3.4 T65 Q110): one to one, the enlarging ring at the station it joins;
 * into a junction, the junction keeps its look and the ring grows at the one station aimed at.
 */
function aimingShape(members: BandStation[], node: JunctionNode, runs: BandRun[]): StationShape {
  const aim = node.aim;
  const others = aim ? members.filter((s) => s.id !== aim.movingId) : [];
  const near = (s: BandStation) => aim != null && s.id === aim.id && Math.abs(s.minutes - aim.minutes) <= JOIN_TOLERANCE_MINUTES + JUNCTION_EPS;
  const aimed = others.find(near) ?? others[0];
  const ids = new Set(members.map((s) => s.id));
  if (!aimed || others.length < 2) {
    const sorted = [...members].sort((a, b) => ending(b) - ending(a));
    const x = aimed?.x ?? node.cx;
    return { members: sorted, ids, node, y: (aimed ?? members[0]).y, look: "ring", x0: x, x1: x, r: RING_R, h: RING_R };
  }
  // The growing ring wears the two stations joining, as a one-to-one join's does: the ending colour on top (developer video 9).
  const moving = members.find((s) => s.id === aim?.movingId);
  const pair = [aimed, ...(moving ? [moving] : [])].sort((a, b) => ending(b) - ending(a));
  const segments = pair.map((s) => ({ colour: s.colour, id: s.id, role: s.key }));
  return { ...shapeOf(others, { ...node, joiningActive: false }, runs), ids, aim: { x: aimed.x, y: aimed.y, node: { ...node, segments } } };
}

function shapeOf(members: BandStation[], node: JunctionNode | null, runs: BandRun[]): StationShape {
  if (node?.joiningActive) return aimingShape(members, node, runs);
  const sorted = [...members].sort((a, b) => ending(b) - ending(a));
  const xs = members.map((s) => s.x);
  const base = { members: sorted, ids: new Set(members.map((s) => s.id)), node, y: members[0].y };
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  // By the slots it is stored in, not where it is drawn: a station easing in to a join never makes a capsule (T65 Q92).
  if (new Set(members.map((s) => s.slot)).size > 1) {
    const most = Math.max(...slotsOf(members).map((g) => g.length));
    return { ...base, look: "capsule", x0, x1, r: RING_R, h: capsuleReach(most) };
  }
  const at = node ? node.cx : x0;
  if (!members.some((s) => runOver(runs, s))) return { ...base, look: "ring", x0: at, x1: at, r: RING_R, h: RING_R };
  return { ...base, look: members.every((s) => s.key === "dot") ? "small" : "stop", x0: at, x1: at, r: STOP_R, h: STOP_R };
}

/** Every station's shape: each junction once, then the stations not in one. */
export function stationShapes(stations: BandStation[], runs: BandRun[], nodes: JunctionNode[]): StationShape[] {
  const joined = new Set<BandStation>();
  const shapes: StationShape[] = [];
  for (const node of nodes) {
    const members = nodeMembers(node, stations);
    if (members.length === 0) continue;
    for (const s of members) joined.add(s);
    shapes.push(shapeOf(members, node, runs));
  }
  for (const s of stations) if (!joined.has(s)) shapes.push(shapeOf([s], null, runs));
  return shapes;
}

/** A mark on a Line: centred `at` px along its path, `half` each way. */
export interface Mark {
  id: number;
  at: number;
  half: number;
}

/** A Line as drawn: its activity and its path. */
export interface DrawnLine {
  id: number;
  pts: Pt[];
}

/** Where a Line comes nearest a shape's centre line (a point, or a capsule's span). */
function nearestToShape(pts: Pt[], shape: StationShape): { d: number; at: number } {
  let best = { d: Infinity, at: 0 };
  const step = Math.max(1, (shape.x1 - shape.x0) / 12);
  for (let x = shape.x0; x <= shape.x1 + 0.01; x += step) {
    const n = nearestOnPath(pts, { x, y: shape.y });
    if (n.d < best.d) best = n;
  }
  return best;
}

/** A path's box (the cheap test before any per-segment one). */
function boxOf(pts: Pt[]): { x0: number; x1: number; y0: number; y1: number } {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

/** The marks stations make (Q48): a shape of another activity over a Line's centre line. */
export function stationMarks(lines: DrawnLine[], shapes: StationShape[]): (Mark & { shape: StationShape })[] {
  const out: (Mark & { shape: StationShape })[] = [];
  for (const line of lines) {
    const box = boxOf(line.pts);
    const near = (sh: StationShape) =>
      !sh.ids.has(line.id) && sh.y + sh.h > box.y0 && sh.y - sh.h < box.y1 && sh.x1 + sh.r > box.x0 && sh.x0 - sh.r < box.x1;
    for (const shape of shapes.filter(near)) {
      const best = nearestToShape(line.pts, shape);
      // As long as the shape covers the Line there, its height for one stacking dots, plus 4px each side.
      if (best.d < shape.r) out.push({ id: line.id, at: best.at, half: shape.h * Math.sqrt(1 - (best.d / shape.r) ** 2) + 4, shape });
    }
  }
  return out;
}

/** The sine of the angle two paths cross at, near arc lengths `a` and `b`. */
function crossingSine(p: Pt[], a: number, q: Pt[], b: number): number {
  const u = stretchOf(p, a - 1, a + 1);
  const v = stretchOf(q, b - 1, b + 1);
  if (u.length < 2 || v.length < 2) return 1;
  const ux = u[u.length - 1].x - u[0].x;
  const uy = u[u.length - 1].y - u[0].y;
  const vx = v[v.length - 1].x - v[0].x;
  const vy = v[v.length - 1].y - v[0].y;
  return Math.abs(ux * vy - uy * vx) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1);
}

/** How far the Paper edges run along the top Line each side of a crossing, px (Q43). */
const EDGE_HALF = 12;

/**
 * Crossings in paint order (Q42, Q43, Q49): a Line drawn over one drawn before it gets Paper edges
 * along it there; the one under gets a mark, centred on the crossing, as long as the top Line covers
 * it plus 4px each side.
 */
export function crossingMarks(order: DrawnLine[]): { edges: Map<number, Pt[][]>; marks: Mark[] } {
  const edges = new Map<number, Pt[][]>();
  const marks: Mark[] = [];
  const boxes = order.map((l) => boxOf(l.pts));
  const meet = (a: number, b: number) =>
    boxes[a].x0 <= boxes[b].x1 && boxes[b].x0 <= boxes[a].x1 && boxes[a].y0 <= boxes[b].y1 && boxes[b].y0 <= boxes[a].y1;
  for (let j = 1; j < order.length; j++) {
    for (let i = 0; i < j; i++) {
      if (!meet(i, j)) continue;
      for (const p of crossingsOf(order[j].pts, order[i].pts)) {
        const top = nearestOnPath(order[j].pts, p).at;
        const under = nearestOnPath(order[i].pts, p).at;
        const list = edges.get(order[j].id) ?? [];
        list.push(stretchOf(order[j].pts, top - EDGE_HALF, top + EDGE_HALF));
        edges.set(order[j].id, list);
        const sine = Math.max(0.2, crossingSine(order[j].pts, top, order[i].pts, under));
        marks.push({ id: order[i].id, at: under, half: Math.min(24, LINE_STROKE_W / 2 / sine) + 4 });
      }
    }
  }
  return { edges, marks };
}
