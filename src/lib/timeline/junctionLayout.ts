/**
 * Junction geometry for metro-style Line+Dot joins (visual only — no uuid merge). A junction is
 * stations of two or more activities at one minute in one column, whatever their roles (V3.4 T69
 * Q36); stations meeting in different columns are not joined, and nothing bridges columns (T65 Q58,
 * Q68–Q71).
 */

export const JUNCTION_EPS = 0.01;

/** Soft-join window each side of a partner endpoint: a magnet, kept at 5 minutes when the snap unit went to 1 (V3.4 T60). */
export const JOIN_TOLERANCE_MINUTES = 5;

/** Scale of joining indicator while actively connecting (stage 2). */
export const JOIN_SCALE_ACTIVE = 2;

/**
 * Do not hide a solid endpoint disc unless a junction ring is within this
 * many px of that AO's spine. Prevents a “line missing tip” flash while a
 * station is still springing in from another column after a join. Wide enough for a column's
 * three slots (V3.4 T69: 19px), far short of the next column (64px).
 */
const JOIN_OMIT_PROXIMITY_PX = 24;
/** A slot's weight against minutes when choosing a partner: far below a minute, so time still decides first. */
const SLOT_TIE = 0.001;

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
  /** Each station's slot in its column (V3.4 T69); default 0. */
  startSlot?: number;
  endSlot?: number;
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
  /** At most 2 colours (half/half), never ⅓ pies. */
  segments: JunctionColourSeg[];
  /**
   * True while a soft (tolerance) join is active during manip —
   * drives the enlarged joining indicator.
   */
  joiningActive: boolean;
  /** While aiming: the dragged activity, and the station it aims at (V3.4 T65 Q110). */
  aim?: { movingId: number; id: number; minutes: number };
}

export interface JunctionLayoutResult {
  nodes: JunctionNode[];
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
  /**
   * The columns the manipulated AO's stations are aimed at while a sideways drag is held (V3.4 T65
   * Q68): its stations meet only stations in these. Absent: their own columns.
   */
  aim?: { start: number; end: number };
  /**
   * The slot nearest the pointer in the column aimed at (V3.4 T65 Q110): among stations at one time,
   * the join aims at the one in the nearest slot. Absent: the first found.
   */
  aimSlot?: number;
}

interface Touch {
  id: number;
  minutes: number;
  colour: string;
  lane: number;
  slot: number;
  role: JunctionRole;
  duration: number;
}

/** The manipulated AO's touches in the columns its drag aims at (Q68); every other touch as it is. */
function aimed(t: Touch, soft: SoftJoinContext | null): Touch {
  if (!soft?.aim || t.id !== soft.aoId) return t;
  return { ...t, lane: t.role === "end" ? soft.aim.end : soft.aim.start };
}

function touchesIn(spans: JunctionSpanInput[], soft: SoftJoinContext | null): Touch[] {
  return spans.flatMap(touchesFor).map((t) => aimed(t, soft));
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
        slot: span.startSlot ?? 0,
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
      slot: span.startSlot ?? 0,
      role: "start",
      duration,
    },
    {
      id: span.id,
      minutes: span.end,
      colour: span.colour,
      lane: span.endLane ?? span.lane,
      slot: span.endSlot ?? 0,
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

/** Stations of two activities may join, whatever their roles (V3.4 T69 Q36; ignores time). */
function rolesCanJoin(a: Touch, b: Touch): boolean {
  return a.id !== b.id;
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
  if (!rolesCanJoin(a, b) || a.lane !== b.lane) {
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

/** Cap segments at half/half — never ⅓+ pies. */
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

/**
 * The nearest partner touch the moving touch meets, if nearer than `bestDist`: by time; among
 * stations at one time, the one in the slot nearest the pointer (V3.4 T65 Q110).
 */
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
    const bySlot = soft.aimSlot == null ? 0 : Math.abs(other.slot - soft.aimSlot) * SLOT_TIE;
    const dist = Math.abs(moving.minutes - other.minutes) + bySlot;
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
  const all = touchesIn(spans, soft);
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

/**
 * A join is being aimed while a held drag's moving station is in it, at its exact minute too (V3.4
 * T62 B8: passing through the exact minute used to end the aim, so its enlarge replayed). A drop
 * settling onto its partner (`aiming: false`) is no longer aiming.
 */
function isAiming(members: Touch[], soft: SoftJoinContext | null): boolean {
  return soft != null && soft.aiming !== false && members.some((m) => isSoftMovingTouch(m, soft));
}

/**
 * A join's one ring, in its one column: ends first, then starts / Dots. Its X follows a station
 * that isn't being dragged, so the ring stays on the partner while the dragged station comes in.
 */
function nodeOf(
  members: Touch[],
  anchorMinutes: number,
  soft: SoftJoinContext | null,
  spineXForLane: (lane: number) => number,
): JunctionNode | null {
  const segments = distinctWedges(
    [...members.filter((m) => m.role === "end"), ...members.filter((m) => m.role !== "end")].map((m) => ({
      colour: m.colour,
      id: m.id,
      role: m.role,
    })),
  );
  if (segments.length === 0) return null;
  const lane = members[0].lane;
  const owner = members.find((m) => !soft || !isSoftMovingTouch(m, soft)) ?? members[0];
  return {
    minutes: anchorMinutes,
    cx: spineXForLane(lane),
    lane,
    ownerId: owner.id,
    localIds: new Set(members.map((m) => m.id)),
    segments,
    joiningActive: isAiming(members, soft),
  };
}

/**
 * One node per junction, in its column.
 *
 * Clustering is by **endpoint touch**, not AO id — so Orange→Blue→Green
 * stays two separate joins (Blue start vs Blue end), never one 3-colour site.
 */
export function layoutJunctions(
  spans: JunctionSpanInput[],
  spineXForLane: (lane: number) => number,
  soft: SoftJoinContext | null = null,
): JunctionLayoutResult {
  const allTouches = touchesIn(spans, soft);
  if (allTouches.length < 2) return { nodes: [] };
  const parent = new Map<string, string>();
  const edges = meetingEdges(allTouches, soft, parent);
  const nodes: JunctionNode[] = [];
  for (const [root, members] of joinComponents(edges, parent)) {
    if (new Set(members.map((m) => m.id)).size < 2) continue;
    const memberEdges = edges.filter(
      (e) =>
        find(parent, touchKey(e.a)) === root &&
        find(parent, touchKey(e.b)) === root,
    );
    const node = nodeOf(members, joinAnchorMinutes(memberEdges), soft, spineXForLane);
    if (node?.joiningActive && soft) node.aim = aimOf(spans, soft);
    if (node) nodes.push(node);
  }
  return { nodes };
}

/** The station an aiming drag joins: the commit's own partner (`findJoinSnapTarget`). */
function aimOf(spans: JunctionSpanInput[], soft: SoftJoinContext): JunctionNode["aim"] {
  const snap = findJoinSnapTarget(spans, soft);
  return snap ? { movingId: soft.aoId, id: snap.partnerId, minutes: snap.snapTo } : undefined;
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
