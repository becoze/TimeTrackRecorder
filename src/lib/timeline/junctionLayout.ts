/** Junction geometry for metro-style Line+Dot joins (visual only — no uuid merge). */

import { SNAP_MINUTES } from "./timeMath";

export const JUNCTION_EPS = 0.01;

/** 2 × 5-min units — backward join hit-box (timeline.md / join UX). */
export const JOIN_BACK_UNITS = 2;
export const JOIN_TOLERANCE_MINUTES = JOIN_BACK_UNITS * SNAP_MINUTES;

/** Scale of joining indicator while actively connecting (stage 2). */
export const JOIN_SCALE_ACTIVE = 2;

/**
 * Do not hide a solid endpoint disc unless a junction ring is within this
 * many px of that AO's spine. Prevents a “line missing tip” flash while a
 * partner is still springing in from another column (same packed lane, divergent X).
 */
export const JOIN_OMIT_PROXIMITY_PX = 14;

export type JunctionRole = "start" | "end" | "dot";

export interface JunctionSpanInput {
  id: number;
  start: number;
  end: number;
  colour: string;
  lane: number;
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
      lane: span.lane,
      role: "end",
      duration,
    },
  ];
}

/**
 * Join hit-box tolerance (minutes).
 * Lines shorter than 2 units (10 min) require exact meet; otherwise 10 min backward.
 */
export function joinToleranceMinutes(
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
 * Hit box: moving time is in [target − tol, target] (backward from target).
 * Exact mode uses JUNCTION_EPS as tol.
 */
export function inJoinHitBox(
  movingMinutes: number,
  targetMinutes: number,
  tolerance: number,
): boolean {
  const lo = targetMinutes - tolerance;
  const hi = targetMinutes + JUNCTION_EPS;
  return movingMinutes + JUNCTION_EPS >= lo && movingMinutes <= hi;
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
    for (const other of all) {
      if (other.id === moving.id) continue;
      const result = touchesMeet(moving, other, soft);
      if (!result.meet) continue;
      const dist = Math.abs(moving.minutes - other.minutes);
      if (dist >= bestDist) continue;
      bestDist = dist;
      const applyTo: "start" | "end" =
        moving.role === "end" ? "end" : "start";
      best = {
        snapTo: other.minutes,
        partnerId: other.id,
        applyTo,
      };
    }
  }
  return best;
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

  type Edge = {
    a: Touch;
    b: Touch;
    soft: boolean;
    anchorMinutes: number;
  };
  const edges: Edge[] = [];
  const parent = new Map<string, string>();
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

  if (edges.length === 0) {
    return { nodes: [], bridges: [] };
  }

  // Components of meeting *endpoints* (Blue start ≠ Blue end).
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

  const nodes: JunctionNode[] = [];
  const bridges: JunctionBridge[] = [];
  const seenNode = new Set<string>();
  const seenBridge = new Set<string>();

  for (const [root, members] of comps) {
    if (new Set(members.map((m) => m.id)).size < 2) continue;

    const memberEdges = edges.filter(
      (e) =>
        find(parent, touchKey(e.a)) === root &&
        find(parent, touchKey(e.b)) === root,
    );
    const joiningActive = memberEdges.some((e) => e.soft);
    const anchorMinutes =
      memberEdges.find((e) => e.soft)?.anchorMinutes ??
      memberEdges.reduce((s, e) => s + e.anchorMinutes, 0) /
        Math.max(1, memberEdges.length);

    const lanes = [...new Set(members.map((m) => m.lane))].sort(
      (a, b) => a - b,
    );

    for (const lane of lanes) {
      const onLane = members.filter((m) => m.lane === lane);
      if (onLane.length === 0) continue;
      const ownerId = onLane[0].id;
      const localIds = new Set(onLane.map((m) => m.id));

      let segs: JunctionColourSeg[] = [
        ...onLane.filter((m) => m.role === "end"),
        ...onLane.filter((m) => m.role === "start" || m.role === "dot"),
      ].map((m) => ({
        colour: m.colour,
        id: m.id,
        role: m.role,
      }));

      // Cross-lane: add nearest partner colour for half/half (never 3+ on one ring).
      if (segs.length === 1 && lanes.length > 1) {
        const local = segs[0];
        const partners = members.filter((m) => {
          if (m.id === local.id) return false;
          return rolesCanJoin(
            {
              id: local.id,
              minutes: anchorMinutes,
              colour: local.colour,
              lane,
              role: local.role,
              duration: 0,
            },
            m,
          );
        });
        partners.sort(
          (a, b) =>
            Math.abs(a.lane - lane) - Math.abs(b.lane - lane) || a.id - b.id,
        );
        if (partners[0]) {
          const p = partners[0];
          if (local.role === "end") {
            segs = [local, { colour: p.colour, id: p.id, role: p.role }];
          } else {
            segs = [{ colour: p.colour, id: p.id, role: p.role }, local];
          }
        }
      }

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
      const capped = toHalfHalf(byColour);
      if (capped.length === 0) continue;

      const key = `${anchorMinutes.toFixed(2)}:${lane}:${root}`;
      if (seenNode.has(key)) continue;
      seenNode.add(key);

      nodes.push({
        minutes: anchorMinutes,
        cx: spineXForLane(lane),
        lane,
        ownerId,
        localIds,
        segments: capped,
        joiningActive,
      });
    }

    for (const e of memberEdges) {
      if (!isBridgeEligibleEdge(e.a, e.b)) continue;
      const lane0 = Math.min(e.a.lane, e.b.lane);
      const lane1 = Math.max(e.a.lane, e.b.lane);
      if (lane0 === lane1) continue;
      const left = e.a.lane <= e.b.lane ? e.a : e.b;
      const right = e.a.lane <= e.b.lane ? e.b : e.a;
      const x0 = spineXForLane(lane0);
      const x1 = spineXForLane(lane1);
      const bKey = `${anchorMinutes.toFixed(2)}:${lane0}:${lane1}:${root}`;
      if (seenBridge.has(bKey) || Math.abs(x1 - x0) < 1) continue;
      seenBridge.add(bKey);
      bridges.push({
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

  return { nodes, bridges };
}

/** Whether an AO should omit its solid endpoint disc at start/end. */
export function junctionOmitFlags(
  aoId: number,
  startM: number,
  endM: number,
  nodes: JunctionNode[],
  /** Animated spine X for this AO — required to avoid omit-before-ring-arrives. */
  spineX?: number,
): { omitStart: boolean; omitEnd: boolean } {
  let omitStart = false;
  let omitEnd = false;
  for (const n of nodes) {
    if (!n.localIds.has(aoId)) continue;
    // Ring is painted at n.cx (owner spine). Keep the local disc until the ring
    // is actually near this AO — e.g. during cross-column settle after join.
    if (
      spineX != null &&
      Math.abs(n.cx - spineX) > JOIN_OMIT_PROXIMITY_PX
    ) {
      continue;
    }
    const dStart = Math.abs(n.minutes - startM);
    const dEnd = Math.abs(n.minutes - endM);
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
