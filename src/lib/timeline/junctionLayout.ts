/** Junction geometry for metro-style Line+Dot joins (visual only — no uuid merge). */

export const JUNCTION_EPS = 0.01;

/** Soft-join window each side of a partner endpoint: a magnet, kept at 5 minutes when the snap unit went to 1 (V3.4 T60). */
export const JOIN_TOLERANCE_MINUTES = 5;

/** Scale of joining indicator while actively connecting (stage 2). */
export const JOIN_SCALE_ACTIVE = 2;

/**
 * Do not hide a solid endpoint disc unless a junction ring is within this
 * many px of that AO's spine. Prevents a “line missing tip” flash while a
 * partner is still springing in from another column (same packed lane, divergent X).
 */
const JOIN_OMIT_PROXIMITY_PX = 14;

export type JunctionRole = "start" | "end" | "dot";

export interface JunctionSpanInput {
  id: number;
  start: number;
  end: number;
  colour: string;
  /** The start station's column (a Dot's only one). */
  lane: number;
  /** The end station's column when it differs (a turned Line, V3.4 T62); default `lane`. */
  endLane?: number;
}

export interface JunctionColourSeg {
  colour: string;
  /** AO that contributed this wedge (for hit-test). */
  id: number;
  role: JunctionRole;
}

export interface JunctionNode {
  minutes: number;
  /** Spine X for this node. */
  cx: number;
  lane: number;
  /**
   * AO that lives on this spine at this join — use for animated X
   * (never a partner AO on another lane).
   */
  ownerId: number;
  /** AOs whose endpoint discs on this spine are replaced by this node. */
  localIds: Set<number>;
  /** At most 2 colours (half/half). Multi-AO cross-lane uses bridges instead of ⅓ pies. */
  segments: JunctionColourSeg[];
  /**
   * True while a soft (tolerance) join is active during manip —
   * drives the enlarged joining indicator.
   */
  joiningActive: boolean;
}

export interface JunctionBridge {
  minutes: number;
  x0: number;
  x1: number;
  /** Lane indices the bridge connects (for X refresh). */
  lane0: number;
  lane1: number;
  /** Colour at lane0 end of the bridge (for gradient). */
  colour0: string;
  /** Colour at lane1 end of the bridge (for gradient). */
  colour1: string;
}

export interface JunctionLayoutResult {
  nodes: JunctionNode[];
  bridges: JunctionBridge[];
}

/** Which endpoint(s) of the manipulated AO are moving. */
export type SoftJoinMoving = "start" | "end" | "both";

export interface SoftJoinContext {
  aoId: number;
  moving: SoftJoinMoving;
  /**
   * False while a released drag settles onto its partner (V3.4 T62): the join still shows, so it
   * never blinks out, but no longer enlarged, so it shrinks back. Absent = aiming (a held drag).
   */
  aiming?: boolean;
}

interface Touch {
  id: number;
  minutes: number;
  colour: string;
  lane: number;
  role: JunctionRole;
  duration: number;
}

/** Identity of one endpoint — never merge an AO's start with its end via union. */
function touchKey(t: Touch): string {
  return `${t.id}:${t.role}`;
}

function touchesFor(span: JunctionSpanInput): Touch[] {
  const duration = Math.abs(span.end - span.start);
  const isDot = duration < JUNCTION_EPS;
  if (isDot) {
    return [
      {
        id: span.id,
        minutes: span.start,
        colour: span.colour,
        lane: span.lane,
        role: "dot",
        duration,
      },
    ];
  }
  return [
    {
      id: span.id,
      minutes: span.start,
      colour: span.colour,
      lane: span.lane,
      role: "start",
      duration,
    },
    {
      id: span.id,
      minutes: span.end,
      colour: span.colour,
      lane: span.endLane ?? span.lane,
      role: "end",
      duration,
    },
  ];
}

/**
 * Join hit-box tolerance (minutes).
 * Lines shorter than 5 min require exact meet; otherwise ±5 min.
 */
function joinToleranceMinutes(
  durationA: number,
  durationB: number,
): number {
  if (
    durationA < JOIN_TOLERANCE_MINUTES - JUNCTION_EPS ||
    durationB < JOIN_TOLERANCE_MINUTES - JUNCTION_EPS
  ) {
    return JUNCTION_EPS;
  }
  return JOIN_TOLERANCE_MINUTES;
}

/**
 * Hit box: moving time is within `tolerance` before or after the target.
 * Exact mode uses JUNCTION_EPS as tol.
 */
function inJoinHitBox(
  movingMinutes: number,
  targetMinutes: number,
  tolerance: number,
): boolean {
  const lo = targetMinutes - tolerance;
  const hi = targetMinutes + tolerance;
  return (
    movingMinutes + JUNCTION_EPS >= lo &&
    movingMinutes - JUNCTION_EPS <= hi
  );
}

function isSoftMovingTouch(t: Touch, soft: SoftJoinContext): boolean {
  if (t.id !== soft.aoId) return false;
  if (soft.moving === "both") return true;
  if (soft.moving === "start") {
    return t.role === "start" || t.role === "dot";
  }
  return t.role === "end" || t.role === "dot";
}

/** Role adjacency for end↔start / shared dots (ignores time). */
function rolesCanJoin(a: Touch, b: Touch): boolean {
  if (a.id === b.id) return false;
  const adj =
    (a.role === "end" && (b.role === "start" || b.role === "dot")) ||
    (b.role === "end" && (a.role === "start" || a.role === "dot"));
  const sharedDots = a.role === "dot" && b.role === "dot";
  return adj || sharedDots;
}

/**
 * Whether two touches form a join under exact or soft (manip) rules.
 * Soft: only when the manipulated moving endpoint is one of the pair.
 */
function touchesMeet(
  a: Touch,
  b: Touch,
  soft: SoftJoinContext | null,
): { meet: boolean; soft: boolean; anchorMinutes: number } {
  if (!rolesCanJoin(a, b)) {
    return { meet: false, soft: false, anchorMinutes: a.minutes };
  }
  const tol = joinToleranceMinutes(a.duration, b.duration);
  const exact = Math.abs(a.minutes - b.minutes) < JUNCTION_EPS;
  if (exact) {
    return {
      meet: true,
      soft: false,
      anchorMinutes: (a.minutes + b.minutes) / 2,
    };
  }

  if (!soft) {
    return { meet: false, soft: false, anchorMinutes: a.minutes };
  }

  const aMoving = isSoftMovingTouch(a, soft);
  const bMoving = isSoftMovingTouch(b, soft);
  if (aMoving === bMoving) {
    if (!(aMoving && bMoving)) {
      return { meet: false, soft: false, anchorMinutes: a.minutes };
    }
  }

  let moving: Touch;
  let target: Touch;
  if (aMoving && !bMoving) {
    moving = a;
    target = b;
  } else if (bMoving && !aMoving) {
    moving = b;
    target = a;
  } else {
    if (
      inJoinHitBox(a.minutes, b.minutes, tol) ||
      inJoinHitBox(b.minutes, a.minutes, tol)
    ) {
      return {
        meet: true,
        soft: tol > JUNCTION_EPS + 0.001,
        anchorMinutes: (a.minutes + b.minutes) / 2,
      };
    }
    return { meet: false, soft: false, anchorMinutes: a.minutes };
  }

  if (!inJoinHitBox(moving.minutes, target.minutes, tol)) {
    return { meet: false, soft: false, anchorMinutes: a.minutes };
  }
  return {
    meet: true,
    soft: tol > JUNCTION_EPS + 0.001,
    anchorMinutes: target.minutes,
  };
}

/** True when a join edge should paint a cross-lane bridge. */
function isBridgeEligibleEdge(a: Touch, b: Touch): boolean {
  if (a.id === b.id) return false;
  if (a.lane === b.lane) return false;
  if (a.role === "end" && b.role === "end") return false;
  const aStart = a.role === "start" || a.role === "dot";
  const bStart = b.role === "start" || b.role === "dot";
  if (!aStart && !bStart) return false;
  const endToStart =
    (a.role === "end" && bStart) || (b.role === "end" && aStart);
  const sharedDots = a.role === "dot" && b.role === "dot";
  return endToStart || sharedDots;
}

/** Union-find on touch keys (not AO ids). */
function find(parent: Map<string, string>, x: string): string {
  let p = parent.get(x) ?? x;
  while (p !== (parent.get(p) ?? p)) {
    p = parent.get(p) ?? p;
  }
  parent.set(x, p);
  return p;
}

function union(parent: Map<string, string>, a: string, b: string) {
  const ra = find(parent, a);
  const rb = find(parent, b);
  if (ra !== rb) parent.set(ra, rb);
}

/** Cap segments at half/half — never ⅓+ pies (bridges handle multi-column). */
function toHalfHalf(segs: JunctionColourSeg[]): JunctionColourSeg[] {
  if (segs.length <= 2) return segs;
  const ending = segs.find((s) => s.role === "end");
  const starting = segs.find((s) => s.role === "start" || s.role === "dot");
  if (ending && starting && ending.colour !== starting.colour) {
    return [ending, starting];
  }
  const uniq: JunctionColourSeg[] = [];
  for (const s of segs) {
    if (!uniq.some((u) => u.colour === s.colour)) uniq.push(s);
    if (uniq.length === 2) break;
  }
  return uniq;
}

export interface JoinSnapTarget {
  /** Minutes to assign to the moving endpoint. */
  snapTo: number;
  partnerId: number;
  /** 'start' | 'end' of the manipulated AO to rewrite. */
  applyTo: "start" | "end";
}

/** The nearest partner touch the moving touch meets, if nearer than `bestDist`. */
function nearerSnap(
  moving: Touch,
  all: Touch[],
  soft: SoftJoinContext,
  bestDist: number,
): { dist: number; target: JoinSnapTarget } | null {
  let best: { dist: number; target: JoinSnapTarget } | null = null;
  let limit = bestDist;
  for (const other of all) {
    if (other.id === moving.id) continue;
    if (!touchesMeet(moving, other, soft).meet) continue;
    const dist = Math.abs(moving.minutes - other.minutes);
    if (dist >= limit) continue;
    limit = dist;
    best = {
      dist,
      target: {
        snapTo: other.minutes,
        partnerId: other.id,
        applyTo: moving.role === "end" ? "end" : "start",
      },
    };
  }
  return best;
}

/**
 * Find the best soft-join snap for the manipulated AO (for commit).
 * Prefers the nearest partner by |Δt| within the hit box.
 */
export function findJoinSnapTarget(
  spans: JunctionSpanInput[],
  soft: SoftJoinContext,
): JoinSnapTarget | null {
  const all = spans.flatMap(touchesFor);
  const movingTouches = all.filter((t) => isSoftMovingTouch(t, soft));
  if (movingTouches.length === 0) return null;

  let best: JoinSnapTarget | null = null;
  let bestDist = Infinity;
  for (const moving of movingTouches) {
    const found = nearerSnap(moving, all, soft, bestDist);
    if (!found) continue;
    bestDist = found.dist;
    best = found.target;
  }
  return best;
}

type Edge = {
  a: Touch;
  b: Touch;
  soft: boolean;
  anchorMinutes: number;
};

/** Every meeting pair of touches, unioned in `parent` (one set per join). */
function meetingEdges(
  allTouches: Touch[],
  soft: SoftJoinContext | null,
  parent: Map<string, string>,
): Edge[] {
  const edges: Edge[] = [];
  for (const t of allTouches) parent.set(touchKey(t), touchKey(t));
  for (let i = 0; i < allTouches.length; i++) {
    for (let j = i + 1; j < allTouches.length; j++) {
      const a = allTouches[i];
      const b = allTouches[j];
      const m = touchesMeet(a, b, soft);
      if (!m.meet) continue;
      union(parent, touchKey(a), touchKey(b));
      edges.push({ a, b, soft: m.soft, anchorMinutes: m.anchorMinutes });
    }
  }
  return edges;
}

/** Components of meeting *endpoints* (Blue start ≠ Blue end), keyed by union root. */
function joinComponents(edges: Edge[], parent: Map<string, string>): Map<string, Touch[]> {
  const comps = new Map<string, Touch[]>();
  const seenTouch = new Set<string>();
  for (const e of edges) {
    for (const t of [e.a, e.b]) {
      const k = touchKey(t);
      if (seenTouch.has(k)) continue;
      seenTouch.add(k);
      const root = find(parent, k);
      const list = comps.get(root) ?? [];
      list.push(t);
      comps.set(root, list);
    }
  }
  return comps;
}

/** A soft edge's anchor wins (the join being made); otherwise the edges' mean anchor. */
function joinAnchorMinutes(memberEdges: Edge[]): number {
  return (
    memberEdges.find((e) => e.soft)?.anchorMinutes ??
    memberEdges.reduce((s, e) => s + e.anchorMinutes, 0) /
      Math.max(1, memberEdges.length)
  );
}

/** Cross-lane: pair a lone local wedge with the nearest partner's colour (never 3+ on one ring). */
function withCrossLanePartner(
  local: JunctionColourSeg,
  members: Touch[],
  lane: number,
  anchorMinutes: number,
): JunctionColourSeg[] {
  const localTouch: Touch = {
    id: local.id,
    minutes: anchorMinutes,
    colour: local.colour,
    lane,
    role: local.role,
    duration: 0,
  };
  const partners = members.filter((m) => m.id !== local.id && rolesCanJoin(localTouch, m));
  partners.sort(
    (a, b) =>
      Math.abs(a.lane - lane) - Math.abs(b.lane - lane) || a.id - b.id,
  );
  const nearest = partners.slice(0, 1).map((p) => ({ colour: p.colour, id: p.id, role: p.role }));
  return local.role === "end" ? [local, ...nearest] : [...nearest, local];
}

/** One wedge per AO endpoint, then one per colour, capped at half/half. */
function distinctWedges(segs: JunctionColourSeg[]): JunctionColourSeg[] {
  const dedup: JunctionColourSeg[] = [];
  for (const s of segs) {
    if (!dedup.some((d) => d.id === s.id && d.role === s.role)) {
      dedup.push(s);
    }
  }
  const byColour: JunctionColourSeg[] = [];
  for (const s of dedup) {
    if (!byColour.some((d) => d.colour === s.colour)) byColour.push(s);
  }
  return toHalfHalf(byColour);
}

/** The ring wedges on one lane: ends first, then starts / dots; a lone wedge borrows a partner. */
function laneWedges(
  onLane: Touch[],
  members: Touch[],
  lane: number,
  laneCount: number,
  anchorMinutes: number,
): JunctionColourSeg[] {
  let segs: JunctionColourSeg[] = [
    ...onLane.filter((m) => m.role === "end"),
    ...onLane.filter((m) => m.role === "start" || m.role === "dot"),
  ].map((m) => ({
    colour: m.colour,
    id: m.id,
    role: m.role,
  }));
  if (segs.length === 1 && laneCount > 1) {
    segs = withCrossLanePartner(segs[0], members, lane, anchorMinutes);
  }
  return distinctWedges(segs);
}

/** One layout pass: the results and the keys already placed, shared by every join. */
type LayoutOut = {
  spineXForLane: (lane: number) => number;
  nodes: JunctionNode[];
  bridges: JunctionBridge[];
  seenNode: Set<string>;
  seenBridge: Set<string>;
};

/**
 * A join is being aimed while a held drag's moving station is in it, at its exact minute too (V3.4
 * T62 B8: passing through the exact minute used to end the aim, so its enlarge replayed). A drop
 * settling onto its partner (`aiming: false`) is no longer aiming.
 */
function isAiming(members: Touch[], soft: SoftJoinContext | null): boolean {
  return soft != null && soft.aiming !== false && members.some((m) => isSoftMovingTouch(m, soft));
}

/** One node per lane the join touches. */
function placeNodes(
  out: LayoutOut,
  root: string,
  members: Touch[],
  anchorMinutes: number,
  joiningActive: boolean,
): void {
  const lanes = [...new Set(members.map((m) => m.lane))].sort((a, b) => a - b);
  for (const lane of lanes) {
    const onLane = members.filter((m) => m.lane === lane);
    if (onLane.length === 0) continue;
    const capped = laneWedges(onLane, members, lane, lanes.length, anchorMinutes);
    if (capped.length === 0) continue;

    const key = `${anchorMinutes.toFixed(2)}:${lane}:${root}`;
    if (out.seenNode.has(key)) continue;
    out.seenNode.add(key);

    out.nodes.push({
      minutes: anchorMinutes,
      cx: out.spineXForLane(lane),
      lane,
      ownerId: onLane[0].id,
      localIds: new Set(onLane.map((m) => m.id)),
      segments: capped,
      joiningActive,
    });
  }
}

/** A horizontal bridge for each cross-lane end→start (or shared Dot) edge, once per lane pair. */
function placeBridges(out: LayoutOut, root: string, memberEdges: Edge[], anchorMinutes: number): void {
  for (const e of memberEdges) {
    if (!isBridgeEligibleEdge(e.a, e.b)) continue;
    const lane0 = Math.min(e.a.lane, e.b.lane);
    const lane1 = Math.max(e.a.lane, e.b.lane);
    if (lane0 === lane1) continue;
    const left = e.a.lane <= e.b.lane ? e.a : e.b;
    const right = e.a.lane <= e.b.lane ? e.b : e.a;
    const x0 = out.spineXForLane(lane0);
    const x1 = out.spineXForLane(lane1);
    const bKey = `${anchorMinutes.toFixed(2)}:${lane0}:${lane1}:${root}`;
    if (out.seenBridge.has(bKey) || Math.abs(x1 - x0) < 1) continue;
    out.seenBridge.add(bKey);
    out.bridges.push({
      minutes: anchorMinutes,
      x0: Math.min(x0, x1),
      x1: Math.max(x0, x1),
      lane0,
      lane1,
      colour0: left.colour,
      colour1: right.colour,
    });
  }
}

/**
 * Build per-spine junction nodes + horizontal bridges between columns.
 *
 * Clustering is by **endpoint touch**, not AO id — so Orange→Blue→Green
 * stays two separate joins (Blue start vs Blue end), never one 3-colour site.
 */
export function layoutJunctions(
  spans: JunctionSpanInput[],
  spineXForLane: (lane: number) => number,
  soft: SoftJoinContext | null = null,
): JunctionLayoutResult {
  const allTouches = spans.flatMap(touchesFor);
  if (allTouches.length < 2) {
    return { nodes: [], bridges: [] };
  }
  const parent = new Map<string, string>();
  const edges = meetingEdges(allTouches, soft, parent);
  if (edges.length === 0) {
    return { nodes: [], bridges: [] };
  }

  const out: LayoutOut = {
    spineXForLane,
    nodes: [],
    bridges: [],
    seenNode: new Set(),
    seenBridge: new Set(),
  };
  for (const [root, members] of joinComponents(edges, parent)) {
    if (new Set(members.map((m) => m.id)).size < 2) continue;
    const memberEdges = edges.filter(
      (e) =>
        find(parent, touchKey(e.a)) === root &&
        find(parent, touchKey(e.b)) === root,
    );
    const anchorMinutes = joinAnchorMinutes(memberEdges);
    placeNodes(out, root, members, anchorMinutes, isAiming(members, soft));
    placeBridges(out, root, memberEdges, anchorMinutes);
  }
  return { nodes: out.nodes, bridges: out.bridges };
}

/**
 * True while a join ring is still far from this AO's own end (painted at n.cx, the owner spine):
 * keep the local disc until the ring arrives, e.g. during a cross-column settle after a join.
 * The end nearer the ring counts; a turned Line's end station has its own X (V3.4 T62).
 */
function ringStillFar(
  n: JunctionNode,
  near: { dStart: number; dEnd: number },
  spineX: number | undefined,
  endSpineX: number | undefined,
): boolean {
  const x = near.dEnd < near.dStart ? (endSpineX ?? spineX) : spineX;
  return x != null && Math.abs(n.cx - x) > JOIN_OMIT_PROXIMITY_PX;
}

/** Whether an AO should omit its solid endpoint disc at start/end. */
export function junctionOmitFlags(
  aoId: number,
  startM: number,
  endM: number,
  nodes: JunctionNode[],
  /** Animated spine X for this AO — required to avoid omit-before-ring-arrives. */
  spineX?: number,
  /** The end station's X when it is in another column (a turned Line, V3.4 T62). */
  endSpineX?: number,
): { omitStart: boolean; omitEnd: boolean } {
  let omitStart = false;
  let omitEnd = false;
  for (const n of nodes) {
    if (!n.localIds.has(aoId)) continue;
    const dStart = Math.abs(n.minutes - startM);
    const dEnd = Math.abs(n.minutes - endM);
    if (ringStillFar(n, { dStart, dEnd }, spineX, endSpineX)) continue;
    // Only omit the endpoint that actually sits on this join (closer one).
    if (dStart <= JOIN_TOLERANCE_MINUTES + JUNCTION_EPS && dStart < dEnd - JUNCTION_EPS) {
      omitStart = true;
    } else if (dEnd <= JOIN_TOLERANCE_MINUTES + JUNCTION_EPS && dEnd < dStart - JUNCTION_EPS) {
      omitEnd = true;
    } else if (dStart < JUNCTION_EPS) {
      omitStart = true;
    } else if (dEnd < JUNCTION_EPS) {
      omitEnd = true;
    } else if (
      dStart <= JOIN_TOLERANCE_MINUTES + JUNCTION_EPS &&
      Math.abs(dStart - dEnd) < JUNCTION_EPS
    ) {
      // Dot AO (start≈end): omit both.
      omitStart = true;
      omitEnd = true;
    }
  }
  return { omitStart, omitEnd };
}
