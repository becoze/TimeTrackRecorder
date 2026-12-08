/**
 * The canvas's one motion core (V3.4 T62 A13, G1–G4). Every activity drawn has six coordinates:
 * its start and end station's X (px) and time (absolute minutes), its label's slide (px) while its
 * station menus show (T65), and its bend's time (minutes after the start, T66 Q8). Each has a target, and the value
 * shown moves to it on a spring. Every change is "the target moved": a drag (follow), the recenter
 * onto the pointer, a drop's settle and column snap, a time edit, and later Sort, Curve, ▲ / ▼.
 *
 * Plain TS: the canvas shell sets targets and reads the values; its motion loop steps the springs.
 */
import { SPRING_DIRECT, SPRING_LANE, SpringValue, type SpringConfig } from "../timeline/spring";

export interface AoCoords {
  startX: number;
  endX: number;
  startAbs: number;
  endAbs: number;
  /** How far the label slides right, px: out while the row's station menus show (V3.4 T65, T64 Q21). */
  labelX: number;
  /** The bend, minutes after the start (the middle when the row sets none): a straightened bend glides (V3.4 T66 Q8). */
  bendMin: number;
}

type Key = keyof AoCoords;
const KEYS: Key[] = ["startX", "endX", "startAbs", "endAbs", "labelX", "bendMin"];
/** The coordinates a start and an end station each hold, in pairs. */
const ENDS: [Key, Key][] = [["startX", "endX"], ["startAbs", "endAbs"]];
/** Where a row's Line is: its place and bend, without the label's slide. */
const STATION_KEYS: Key[] = ["startX", "endX", "startAbs", "endAbs", "bendMin"];
/** The coordinates in minutes, on the time springs; the rest are px. */
const TIME_KEYS: Key[] = ["startAbs", "endAbs", "bendMin"];

/**
 * - `follow`: a held drag, stiff and critically damped (95% of the way in about 120 ms).
 * - `settle`: a drop easing onto its commit and column (the feel of the old release settle).
 * - `change`: a change made elsewhere (an editor time, later Sort / Curve): softer, slow–fast–slow.
 */
export type MotionKind = "follow" | "settle" | "change";

const FOLLOW: SpringConfig = { stiffness: 1600, damping: 80, mass: 1 };
/** The time-change spring; also the station menus' glide back (V3.4 T64 R2g). */
export const CHANGE_SPRING: SpringConfig = { stiffness: 170, damping: 26, mass: 1 };
const CHANGE = CHANGE_SPRING;
const CONFIG: Record<MotionKind, { x: SpringConfig; time: SpringConfig }> = {
  follow: { x: FOLLOW, time: FOLLOW },
  settle: { x: SPRING_LANE, time: SPRING_DIRECT },
  change: { x: CHANGE, time: CHANGE },
};

/** A frame advances the springs by at most this, s: after a stall a motion resumes, never skips (B7a). */
const MAX_STEP_S = 1 / 30;
/** Rest distances: X in px; time in minutes (finer: a minute is several px at most zooms). */
const REST_X = 0.35;
const REST_TIME = 0.05;

const isX = (k: Key) => !TIME_KEYS.includes(k);

export interface AimOptions {
  /** Where a new activity starts showing (default: at its target, no motion), e.g. where it was drawn. */
  from?: Partial<AoCoords>;
  /** Coordinates shown exactly at their target, never on a spring (a running Doing's end at now). */
  exact?: Key[];
  /** No motion at all (reduced motion). */
  instant?: boolean;
  /**
   * A kind for some coordinates instead of the call's (V3.4 T73 Q9, Q14): a create ghost's pointer
   * station follows the pointer while its other station settles onto its column.
   */
  kinds?: Partial<Record<Key, MotionKind>>;
}

interface Item {
  kinds: Record<Key, MotionKind>;
  springs: Record<Key, SpringValue>;
}

export function createAoMotion() {
  const items = new Map<number, Item>();
  const seen = new Set<number>();

  function spring(key: Key, value: number, kind: MotionKind, velocity = 0): SpringValue {
    const s = new SpringValue(value, isX(key) ? CONFIG[kind].x : CONFIG[kind].time, isX(key) ? REST_X : REST_TIME);
    s.velocity = velocity;
    return s;
  }

  /** Points an activity's coordinates at `target` and returns what to show now. */
  function aim(id: number, target: AoCoords, kind: MotionKind, opts: AimOptions = {}): AoCoords {
    seen.add(id);
    const kindOf = (k: Key) => opts.kinds?.[k] ?? kind;
    let item = items.get(id);
    if (!item) {
      const start = { ...target, ...opts.from };
      item = {
        kinds: Object.fromEntries(KEYS.map((k) => [k, kindOf(k)])) as Record<Key, MotionKind>,
        springs: Object.fromEntries(KEYS.map((k) => [k, spring(k, start[k], kindOf(k))])) as Record<Key, SpringValue>,
      };
      items.set(id, item);
    }
    for (const k of KEYS) {
      if (item.kinds[k] === kindOf(k)) continue;
      // A new kind keeps where the coordinate is and how fast it moves: no seam (G2).
      item.springs[k] = spring(k, item.springs[k].value, kindOf(k), item.springs[k].velocity);
      item.kinds[k] = kindOf(k);
    }
    for (const k of KEYS) {
      if (opts.instant || opts.exact?.includes(k)) item.springs[k].jump(target[k]);
      else item.springs[k].setTarget(target[k]);
    }
    return shown(item);
  }

  function shown(item: Item): AoCoords {
    const s = item.springs;
    return Object.fromEntries(KEYS.map((k) => [k, s[k].value])) as unknown as AoCoords;
  }

  /** What an activity shows now, or undefined when the core doesn't hold it. */
  function displayed(id: number): AoCoords | undefined {
    const item = items.get(id);
    return item ? shown(item) : undefined;
  }

  function isMoving(id: number): boolean {
    const item = items.get(id);
    return !!item && KEYS.some((k) => !item.springs[k].atRest);
  }

  /** A row's stations are still on their way (a label sliding doesn't count; V3.4 T65 Q92). */
  function isTravelling(id: number): boolean {
    const item = items.get(id);
    return !!item && STATION_KEYS.some((k) => !item.springs[k].atRest);
  }

  /** Advances every spring by `dt` seconds (capped); true while any still moves. */
  function step(dt: number): boolean {
    const capped = Math.min(Math.max(0, dt), MAX_STEP_S);
    let moving = false;
    for (const item of items.values()) {
      for (const k of KEYS) if (item.springs[k].step(capped)) moving = true;
    }
    return moving;
  }

  /**
   * Hands one activity's motion to another id, every position and speed kept, replacing what that id
   * held (V3.4 T73 Q16: a create ghost becoming its saved row). `swapEnds`: the two keep their stations
   * in the other order (a ghost keeps its first point first; a row, its start).
   */
  function rekey(from: number, to: number, swapEnds = false): void {
    const item = items.get(from);
    if (!item) return; // released before a frame showed it
    items.delete(from);
    if (swapEnds) {
      for (const [a, b] of ENDS) {
        [item.springs[a], item.springs[b]] = [item.springs[b], item.springs[a]];
        [item.kinds[a], item.kinds[b]] = [item.kinds[b], item.kinds[a]];
      }
    }
    items.set(to, item);
  }

  /** After a frame's paint: forget activities not aimed since the last prune (no longer drawn). */
  function prune(): void {
    for (const id of [...items.keys()]) if (!seen.has(id)) items.delete(id);
    seen.clear();
  }

  return {
    aim,
    displayed,
    has: (id: number) => items.has(id),
    ids: () => [...items.keys()],
    isMoving,
    isTravelling,
    movingIds: () => [...items.keys()].filter(isMoving),
    anyMoving: () => [...items.keys()].some(isMoving),
    step,
    prune,
    rekey,
    clear: () => {
      items.clear();
      seen.clear();
    },
  };
}
