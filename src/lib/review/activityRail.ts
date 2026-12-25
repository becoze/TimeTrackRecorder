import type { ActivityObject, GroupTemplateMember } from "../models/types";
import { laneSpineX, stationX } from "../timeline/canvasKit/laneGeometry";
import { storedSpanAbs } from "../timeline/dayIndex";
import type { GapGhost } from "../timeline/gapGhosts";
import { JUNCTION_EPS, layoutJunctions } from "../timeline/junctionLayout";
import type { DayActivityRow, DaySummary } from "./daySummary";

interface Member {
  id: number;
  row: DayActivityRow;
  colour: string | null;
  lane: number;
  order: number;
}

export interface RailStop {
  minute: number;
  lane: number;
  upper: Member[];
  lower: Member[];
  dots: Member[];
}

function stop(minute: number): RailStop {
  return { minute, lane: 0, upper: [], lower: [], dots: [] };
}

interface Route extends Member {
  from: RailStop;
  to: RailStop;
  before: number;
  beforeGap: number;
  gap?: { ghost: GapGhost; a: RailStop; b?: RailStop };
}

type RailItem = ActivityObject | GroupTemplateMember;
function routeFor(row: DayActivityRow, ao: RailItem, date: string, now: Date) {
  const { startAbs, endAbs } = "offset_min" in ao
    ? { startAbs: ao.offset_min, endAbs: ao.offset_min + ao.duration_min }
    : storedSpanAbs(ao, date, now);
  // The minute clock may still be behind a Doing started seconds ago.
  const end = row.kind === "doing" ? Math.max(startAbs + JUNCTION_EPS, endAbs) : endAbs;
  const lane = ao.start_col ?? 0;
  const endLane = ao.end_col ?? lane;
  const startX = stationX(lane, ao.start_slot);
  const endX = stationX(endLane, ao.end_slot);
  const from = stop(startAbs);
  const to = row.kind === "dot" ? from : stop(end);
  return {
    row, id: row.id, colour: row.colour, lane: 0, order: startX, before: 0, beforeGap: 0, from, to, endX,
    span: { id: row.id, start: startAbs, end, lane, endLane, colour: row.colour ?? "" },
  };
}

type Placed = ReturnType<typeof routeFor>;

// Use the canvas's exact joins, including same-role joins and side slots. Keep the
// full times: the clipped ends of overnight rows are not stations at midnight.
function connect(routes: Placed[], byId: ReadonlyMap<number, RailItem>) {
  const spans = routes.filter(r => byId.get(r.id)?.start_col != null).map(r => r.span);
  const index = new Map(routes.map(r => [r.id, r]));
  for (const node of layoutJunctions(spans, laneSpineX).nodes) {
    const shared = stop(node.minutes);
    for (const id of node.localIds) {
      const r = index.get(id)!;
      if (r.row.kind === "dot") r.from = r.to = shared;
      else if (Math.abs(r.span.start - node.minutes) < Math.abs(r.span.end - node.minutes)) r.from = shared;
      else r.to = shared;
    }
  }
  for (const r of routes) {
    if (r.from === r.to) r.from.dots.push(r);
    else {
      r.from.lower.push(r);
      r.to.upper.push(r);
    }
  }
}

function alongside(a: Route, b: Route) {
  if (a.to.minute < b.from.minute || b.to.minute < a.from.minute) return false;
  // Two independent endpoints at one time must still have separate rings.
  return a.to !== b.from && b.to !== a.from;
}

// Order forks by where they lead, merges by where they came from. A repeated
// canvas position keeps its lane. Compress empty columns and reuse idle lanes.
function pack(routes: Placed[]) {
  const columns = new Map<number, Placed[]>();
  for (const r of routes) {
    const arrivesAtFork = r.to.upper.length === 1 && r.to.lower.length > 1;
    if (r.from.lower.length > 1 || arrivesAtFork) r.order = r.endX;
    const group = columns.get(r.order) ?? [];
    group.push(r);
    columns.set(r.order, group);
  }
  const placed: Route[] = [];
  for (const [, group] of [...columns].sort(([a], [b]) => a - b)) {
    let left = 0;
    for (const other of placed) {
      if (group.some(r => alongside(r, other))) left = Math.max(left, other.lane + 1);
    }
    for (const r of group) {
      r.lane = left;
      while (placed.some(p => p.lane === r.lane && alongside(p, r))) r.lane++;
      placed.push(r);
    }
  }
}

// With no main branch, centre a lone stem between the branches. Leave a
// parallel neighbour's lane clear and keep its left-to-right order intact.
function centreStems(routes: Route[]) {
  for (const r of routes) {
    const branches = r.to.lower.length > 1 ? r.to.lower : r.from.upper;
    if (branches.length < 2 || branches.filter(b => b.order === r.order).length === 1) continue;
    if (routes.some(p => p !== r && alongside(p, r))) continue;
    const lanes = branches.map(b => b.lane);
    r.lane = (Math.min(...lanes) + Math.max(...lanes)) / 2;
  }
}

function position(s: RailStop) {
  const byLane = (a: Member, b: Member) => a.lane - b.lane;
  const incoming = s.upper.sort(byLane);
  const outgoing = s.lower.sort(byLane);
  const branches = incoming.length > outgoing.length ? incoming : outgoing;
  // A compressed lane number alone does not make a main branch.
  const straight = incoming.flatMap(a => outgoing.filter(b => b.order === a.order));
  if (straight.length === 1) s.lane = straight[0].lane;
  else if (branches.length) s.lane = (branches[0].lane + branches[branches.length - 1].lane) / 2;
  else s.lane = s.dots[0].lane;
}

const LEVEL = 16;

// Each start has a name row. Reserve a little air for an end between two
// starts so it never appears to join the next Line. Leave space below the last.
function arrange(routes: Route[], stops: RailStop[]) {
  const anchors = new Map<number, Route>();
  for (const r of routes) {
    if (!anchors.has(r.from.minute)) anchors.set(r.from.minute, r);
  }
  const ends = new Map<number, Route>();
  for (const r of routes) {
    if (r.gap) ends.set(r.gap.a.minute, r);
  }
  const times = [...new Set(stops.map(s => s.minute))].sort((a, b) => a - b);
  let space = 0;
  for (const t of times) {
    const row = anchors.get(t);
    if (row) row.before = space;
    const beforeGap = ends.get(t);
    if (beforeGap && !row) beforeGap.beforeGap = space;
    if (row || beforeGap) space = 0;
    else space += LEVEL;
  }
  return { times, tail: Math.max(0, space - LEVEL) };
}

export function activityRail(day: DaySummary, byId: ReadonlyMap<number, RailItem>, now: Date, gaps: GapGhost[], midnight: number) {
  const routes = day.activities.map(row => routeFor(row, byId.get(row.id)!, day.date, now));
  connect(routes, byId);
  pack(routes);
  centreStems(routes);
  const stops = [...new Set(routes.flatMap(r => [r.from, r.to]))];
  for (const station of stops) position(station);
  // The last name before a gap may belong to a shorter, overlapping activity.
  let i = 0;
  const rows: Route[] = routes;
  const index = new Map(rows.map(r => [r.id, r]));
  for (const ghost of gaps) {
    while (i < rows.length && routes[i].span.start <= ghost.from.abs - midnight + JUNCTION_EPS) i++;
    const a = index.get(ghost.from.id)?.to;
    const b = ghost.to.id == null ? undefined : index.get(ghost.to.id)?.from;
    if (i && a) rows[i - 1].gap = { ghost, a, b };
  }
  return { routes: rows, stops, lanes: Math.max(1, ...rows.map(r => r.lane + 1)), ...arrange(rows, stops) };
}

export type ActivityRail = ReturnType<typeof activityRail>;

function dimensions(available: number, lanes: number) {
  if (available < 140 && lanes >= 5) return { origin: 6, normal: 8.5, buffer: 11 };
  if (available <= 174) return { origin: 7, normal: 10, buffer: 15 };
  if (available < 232) return { origin: 10, normal: 12, buffer: 18 };
  return { origin: 16, normal: 16, buffer: 20 };
}

export function railSpacing(available: number, lanes: number) {
  const { origin, normal, buffer } = dimensions(available, lanes);
  const room = Math.max(1, available / 2 - origin - buffer);
  const step = Math.min(normal, room / Math.max(1, lanes - 1));
  return { origin, step, width: origin + (lanes - 1) * step + buffer };
}

export interface RailBox {
  top: number;
  height: number;
}

export function railLevels(rail: ActivityRail, boxes: RailBox[], bottom: number) {
  const levels = new Map<number, number>();
  rail.routes.forEach((r, i) => {
    const { top, height } = boxes[i];
    if (!levels.has(r.from.minute)) {
      const joinedDot = r.from === r.to && (r.from.upper.length || r.from.lower.length);
      levels.set(r.from.minute, joinedDot ? top + height / 2 : top);
    }
    if (r.gap && !levels.has(r.gap.a.minute)) {
      levels.set(r.gap.a.minute, top + height + r.beforeGap);
    }
  });
  let next = bottom;
  for (const time of [...rail.times].reverse()) {
    if (!levels.has(time)) levels.set(time, next);
    next = levels.get(time)! - LEVEL;
  }
  return levels;
}
