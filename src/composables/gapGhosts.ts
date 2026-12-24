// The gap ghosts on a canvas (V3.4 T80; one per shell, Home's): the dotted Lines that offer to fill a
// stretch of time with nothing recorded. The rule is `lib/timeline/gapGhosts.ts`, their look
// `canvasKit/gapDots.ts`; here: which ones show, their fade and hover on the canvas's one motion loop,
// and the click, whose ghost stays under its new Line until that has drawn out.
import type { useCanvasMotion } from "./useCanvasMotion";
import { gapGhosts, whereNow, type GapGhost, type GapRow, type GapStation } from "../lib/timeline/gapGhosts";
import { paintGapDots, type GapDots } from "../lib/timeline/canvasKit/gapDots";
import { GHOST_DIM, pathLength } from "../lib/timeline/canvasKit/joinGhosts";
import { stationX } from "../lib/timeline/canvasKit/laneGeometry";
import { DOT_RADIUS } from "../lib/timeline/canvasKit/metrics";
import { RING_R } from "../lib/timeline/canvasKit/stationLooks";
import { NOW_LINE_WIDTH } from "../lib/timeline/nowCluster";
import { paintTimePill, type PaintFrame } from "../lib/timeline/canvasKit/paintPasses";
import { bendCentreY, distanceToPath, linePath, type Pt } from "../lib/timeline/linePath";
import { SPRING_LABEL_OPEN } from "../lib/timeline/spring";

/** What a canvas gives to have gap ghosts (Home). */
export interface GapSource {
  /** The longest gap offered, minutes; 0 = off. */
  limitMin: () => number;
  /** An activity's times as saved. */
  savedTimes: (id: number) => { startAt: string; endAt: string } | null;
  /** A click: the Line from one saved time to the other, or to now. */
  create: (ghost: GapGhost) => Promise<{ id: number }>;
}

export interface GapGhostsHost {
  source: GapSource;
  /** The activities around the view, their times and columns as stored. */
  rows: () => GapRow[];
  now: () => number;
  contentYAtAbs: (abs: number, dayH: number) => number;
  stamp: (abs: number) => string;
  motion: ReturnType<typeof useCanvasMotion>;
  onInvalidate: () => void;
}

/** One ghost on the canvas, showing or on its way out. */
interface Live {
  ghost: GapGhost;
  sharesStart: boolean;
  /** An earlier ghost of its gap that ends where it does. */
  endsWith: GapGhost | null;
  /** Its path as last painted, content px. */
  pts: Pt[];
}

/** Leave 8 clear pixels to the near edge of Now, or 16 between two station rings. */
const MIN_TO_NOW_PX = RING_R + 8 + NOW_LINE_WIDTH / 2;
const MIN_BETWEEN_STATIONS_PX = 2 * RING_R + 16;
/** A press or a pointer this near a ghost's path is on it, px. */
const REACH_PX = 8;

export function createGapGhosts(host: GapGhostsHost) {
  const { motion } = host;
  /** Every ghost painted: those offered now, and those fading out. */
  const live = new Map<string, Live>();
  /** Those offered now, each gap's in order. */
  let offered: Live[] = [];
  /** The one clicked: it stays until its new Line (`row`, once saved) has drawn out (Q13). */
  let taken: { key: string; row: number | null } | null = null;
  /** The next frame shows its ghosts at once, with no fade. */
  let fresh = true;
  /** How far the hovered one's dark dots have grown: its times come in with them. */
  let grown = 0;

  function pathOf({ from, to }: GapGhost, dayH: number): Pt[] {
    const at = (s: GapStation) => ({ x: stationX(s.col, s.slot), y: host.contentYAtAbs(s.abs, dayH) });
    const a = at(from);
    const b = at(to);
    return linePath(a, b, bendCentreY(a.y, b.y, null, to.abs - from.abs)).points;
  }

  /** A station whose activity is still moving or drawing out: its ghosts wait for it. */
  const busy = ({ id }: GapStation) => id != null && (motion.coords.isTravelling(id) || motion.presenceOf(id) != null);

  /** The ghosts to offer at this zoom; a gap whose first one is too short to see, or waits, shows none. */
  function offers(dayH: number): Live[] {
    const limitMin = host.source.limitMin();
    if (limitMin <= 0) return []; // off: no activity is read
    const all = gapGhosts(host.rows(), host.now(), limitMin, "canvas");
    const tooShort = (g: GapGhost) =>
      g.first && pathLength(pathOf(g, dayH)) < (g.to.id == null ? MIN_TO_NOW_PX : MIN_BETWEEN_STATIONS_PX);
    const closed = new Set(all.filter((g) => tooShort(g) || busy(g.from) || busy(g.to)).map((g) => g.gap));
    return all.map((ghost, i) => {
      const before = all.slice(0, i).filter((g) => g.gap === ghost.gap);
      return {
        ghost,
        sharesStart: before.some((g) => g.from === ghost.from),
        endsWith: before.find((g) => g.to === ghost.to) ?? null,
        pts: pathOf(ghost, dayH),
      };
    }).filter(({ ghost }) => !closed.has(ghost.gap));
  }

  /** The clicked ghost goes the moment its new Line is whole: it is under it, so it needs no fade. */
  function settleTaken() {
    if (taken?.row == null || motion.presenceOf(taken.row) != null) return;
    live.delete(taken.key);
    taken = null;
  }

  /** A ghost this frame (view px), or null once it has faded out. */
  function dotsOf(l: Live, lit: GapGhost | undefined, frame: PaintFrame): GapDots | null {
    const { key, gap, first } = l.ghost;
    const mine = taken?.key === key;
    const stays = mine || offered.some((o) => o.ghost.key === key);
    const shown = motion.ghostToward(`gap:${key}:shown`, stays ? 1 : 0, fresh && stays ? 1 : 0, SPRING_LABEL_OPEN);
    if (!stays && shown < 0.01) return null;
    const dimmed = lit != null && lit.gap === gap && lit.key !== key && !mine;
    return {
      pts: l.pts.map((p) => ({ x: p.x, y: p.y - frame.top })),
      first,
      phase: l.endsWith ? pathLength(pathOf(l.endsWith, frame.dayH)) - pathLength(l.pts) : 0,
      sharesStart: l.sharesStart,
      sharesEnd: l.endsWith != null,
      hover: motion.ghostToward(`gap:${key}:hover`, mine || lit?.key === key ? 1 : 0, 0),
      strength: Math.min(1, shown) * motion.ghostToward(`gap:${key}:dim`, dimmed ? GHOST_DIM : 1, 1),
    };
  }

  /** The ghosts, under every Line; none offered while `hidden`. `hovered`: the one under the pointer. */
  function paint(frame: PaintFrame, hidden: boolean, hovered: string | null) {
    settleTaken();
    offered = hidden ? [] : offers(frame.dayH);
    for (const l of offered) live.set(l.ghost.key, l);
    const lit = offered.find((l) => l.ghost.key === hovered)?.ghost;
    const painted: GapDots[] = [];
    for (const [key, l] of live) {
      const dots = dotsOf(l, lit, frame);
      if (dots) painted.push(dots);
      else live.delete(key);
    }
    fresh = false;
    grown = Math.max(0, ...painted.map((g) => g.hover));
    paintGapDots(frame.ctx, painted.sort((a, b) => a.hover - b.hover), frame.cssH, frame.c.muted);
  }

  /** The hovered ghost's times, beside the part of it in view, in the pill a drawn Line has. */
  function paintTimes(frame: PaintFrame, hovered: string | null) {
    const l = offered.find((o) => o.ghost.key === hovered);
    if (!l || taken?.key === hovered) return;
    const { from, to } = l.ghost;
    const top = Math.max(0, l.pts[0].y - frame.top);
    const bottom = Math.min(frame.cssH, l.pts[l.pts.length - 1].y - frame.top);
    const label = `${host.stamp(from.abs)} – ${host.stamp(to.id == null ? Math.floor(to.abs) : to.abs)}`;
    const right = Math.max(...l.pts.map((p) => p.x));
    paintTimePill(frame, label, right + DOT_RADIUS + 10, (top + bottom) / 2, frame.c.preview, Math.min(1, 2 * grown));
  }

  /** The ghost at a place, content px: the nearest within reach; where two run together, the first (Q20). */
  function at(p: Pt): GapGhost | null {
    let best: GapGhost | null = null;
    let reach = REACH_PX;
    for (const { ghost, pts } of offered) {
      const d = distanceToPath(pts, p);
      if (d > reach) continue;
      best = ghost;
      reach = d - 0.5;
    }
    return best;
  }

  /** A click on a ghost, as it was pressed: its Line is made, and draws out over it. The press may have changed what is offered. */
  async function click(pressed: GapGhost) {
    const ghost = whereNow(pressed, host.rows());
    if (taken?.key === ghost.key) return null;
    const mine = { key: ghost.key, row: null as number | null };
    taken = mine;
    host.onInvalidate();
    try {
      mine.row = (await host.source.create(ghost)).id;
    } catch (err) {
      console.error("Gap create failed", err); // logged only, like a draw's
      if (taken === mine) taken = null;
    }
    host.onInvalidate();
    return mine.row;
  }

  /** The minutes count from a new midnight: every ghost starts again in its new place. */
  function reset() {
    live.clear();
    offered = [];
    taken = null;
    fresh = true;
  }

  return { paint, paintTimes, at, click, reset };
}
