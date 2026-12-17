// The canvas's motion loop (V3.4 T62 A13): it steps the one motion core (every activity's station
// coordinates, `lib/motion/aoMotion.ts`), the join rings' size, the labels' opening (T69) and the
// join picker's ghosts (T65 Q97), the rows entering and leaving (T70 Q14), and repaints while anything moves.
import { JOIN_SCALE_ACTIVE, type JunctionNode } from "../lib/timeline/junctionLayout";
import { CHANGE_SPRING, createAoMotion } from "../lib/motion/aoMotion";
import { prefersReducedMotion, SPRING_JOIN, SPRING_LABEL_OPEN, SpringValue } from "../lib/timeline/spring";

export type CanvasMotionHost = {
  onInvalidate: () => void;
};

/** A frame advances the join rings by at most this, s, like the core (B7a). */
const MAX_STEP_S = 1 / 30;
/** The join picker's ghosts fade out over this when it closes, ms (design record Q24f). */
const GHOST_FADE_MS = 160;

function joinNodeKey(node: JunctionNode): string {
  return `${node.lane}:${[...node.localIds].sort((a, b) => a - b).join("-")}`;
}

export function useCanvasMotion(host: CanvasMotionHost) {
  const coords = createAoMotion();
  const joinScaleSprings = new Map<string, SpringValue>();
  /** Join rings painted this frame; a ring not painted is forgotten (V3.4 T62 B8). */
  const joinSeen = new Set<string>();
  /** Each label's opening, 0 closed … 1 open (V3.4 T69 Q58); a label not painted is forgotten. */
  const labelSprings = new Map<number, SpringValue>();
  const labelSeen = new Set<number>();
  /** Each ghost's drawing out (0 … 1), from its start time on (V3.4 T65 Q97); a ghost not painted is forgotten. */
  const ghostSprings = new Map<string, { spring: SpringValue; from: number }>();
  const ghostSeen = new Set<string>();
  /** Each ghost's hover stroke (grows along it) and its dim while another is hovered, as in the T64 playground (Q104). */
  const ghostTo = new Map<string, SpringValue>();
  /** Each row entering (heading for 1) or leaving (for 0), V3.4 T70; gone once there. */
  const presenceSprings = new Map<number, SpringValue>();
  let ghostsOpen = false;
  let ghostsClosedAt = 0;
  let motionRaf = 0;
  let lastMotionTs = 0;

  function stopMotionLoop() {
    if (motionRaf) {
      cancelAnimationFrame(motionRaf);
      motionRaf = 0;
    }
    lastMotionTs = 0;
  }

  const ghostValues = () => [...[...ghostSprings.values()].map((g) => g.spring), ...ghostTo.values()];

  function anyMotionActive(): boolean {
    if (coords.anyMoving() || ghostsClosedAt > 0) return true;
    if ([...ghostSprings.values()].some((g) => performance.now() < g.from)) return true;
    for (const s of [...joinScaleSprings.values(), ...labelSprings.values(), ...ghostValues(), ...presenceSprings.values()]) {
      if (!s.atRest) return true;
    }
    return false;
  }

  function tickMotion(now: number) {
    const dt = Math.min(lastMotionTs ? (now - lastMotionTs) / 1000 : 1 / 60, MAX_STEP_S);
    lastMotionTs = now;
    let moving = coords.step(dt);
    for (const s of [...joinScaleSprings.values(), ...labelSprings.values(), ...presenceSprings.values()]) {
      if (s.step(dt)) moving = true;
    }
    for (const g of ghostSprings.values()) if (now >= g.from && g.spring.step(dt)) moving = true;
    for (const sp of ghostTo.values()) if (sp.step(dt)) moving = true;
    host.onInvalidate();
    if (moving || anyMotionActive()) {
      motionRaf = requestAnimationFrame(tickMotion);
    } else {
      motionRaf = 0;
      lastMotionTs = 0;
    }
  }

  function ensureMotionLoop() {
    if (motionRaf) return;
    lastMotionTs = 0;
    motionRaf = requestAnimationFrame(tickMotion);
  }

  /**
   * A join ring's size: it follows its target (enlarged while aiming, else normal) from wherever it
   * is. A ring appears at normal size, so every aim grows from there; a re-aim mid-shrink grows back
   * smoothly (V3.4 T62 B8: the old "was aiming" flag survived a ring that vanished, so the next aim
   * started enlarged).
   */
  function joinScaleForNode(node: JunctionNode): number {
    const key = joinNodeKey(node);
    joinSeen.add(key);
    let spring = joinScaleSprings.get(key);
    if (!spring) {
      spring = new SpringValue(1, SPRING_JOIN);
      joinScaleSprings.set(key, spring);
    }
    const target = node.joiningActive ? JOIN_SCALE_ACTIVE : 1;
    if (prefersReducedMotion()) {
      spring.jump(target);
      return target;
    }
    spring.setTarget(target);
    if (!spring.atRest) ensureMotionLoop();
    return spring.value;
  }

  /** How far a label is open, heading for `open` from wherever it is (V3.4 T69 Q58). */
  function labelOpenFor(id: number, open: boolean): number {
    labelSeen.add(id);
    const target = open ? 1 : 0;
    let spring = labelSprings.get(id);
    if (!spring) {
      spring = new SpringValue(0, SPRING_LABEL_OPEN, 0.002);
      labelSprings.set(id, spring);
    }
    if (prefersReducedMotion()) {
      spring.jump(target);
      return target;
    }
    spring.setTarget(target);
    if (!spring.atRest) ensureMotionLoop();
    // Within 1% of closed or open counts as there: never a trace of a label left behind.
    if (Math.abs(spring.value - target) < 0.01) return target;
    return Math.max(0, Math.min(1, spring.value));
  }

  /**
   * How far a join picker ghost has drawn out (V3.4 T65 Q97): nothing until `delayMs` after it first
   * shows (60 ms apart, nearest first), then out on the label's spring; at once with reduce motion.
   */
  function ghostDrawFor(key: string, delayMs: number): number {
    ghostSeen.add(key);
    if (prefersReducedMotion()) return 1;
    let g = ghostSprings.get(key);
    if (!g) {
      g = { spring: new SpringValue(0, SPRING_LABEL_OPEN, 0.002), from: performance.now() + delayMs };
      g.spring.setTarget(1);
      ghostSprings.set(key, g);
    }
    if (performance.now() < g.from || !g.spring.atRest) ensureMotionLoop();
    return g.spring.value >= 0.99 ? 1 : Math.max(0, g.spring.value);
  }

  /**
   * A ghost's hover stroke (0 … 1, growing along it from the clicked station) or its dim (1 … 0.7),
   * heading for `target` on the time-change spring; at once with reduce motion. A gap ghost's fade
   * takes the label's, the quicker one (V3.4 T80).
   */
  function ghostToward(key: string, target: number, start: number, config = CHANGE_SPRING): number {
    ghostSeen.add(key);
    let sp = ghostTo.get(key);
    if (!sp) {
      sp = new SpringValue(start, config, 0.002);
      ghostTo.set(key, sp);
    }
    if (prefersReducedMotion()) {
      sp.jump(target);
      return target;
    }
    sp.setTarget(target);
    if (!sp.atRest) ensureMotionLoop();
    return sp.value;
  }

  /** The ghosts' strength: 1 while the picker is open; after it closes, down to 0 over 160 ms (at once with reduce motion). */
  function ghostFadeFor(open: boolean): number {
    if (open) {
      ghostsOpen = true;
      ghostsClosedAt = 0;
      return 1;
    }
    if (ghostsOpen) {
      ghostsOpen = false;
      ghostsClosedAt = prefersReducedMotion() ? 0 : performance.now();
    }
    if (ghostsClosedAt === 0) return 0;
    const left = 1 - (performance.now() - ghostsClosedAt) / GHOST_FADE_MS;
    if (left <= 0) ghostsClosedAt = 0;
    else ensureMotionLoop();
    return Math.max(0, left);
  }

  /**
   * A row starts entering (`to` 1) or leaving (`to` 0), on the label's spring as in the playground; a
   * row turned back mid-way goes on from where it is. Nothing with reduce motion: it is there or gone.
   */
  function presenceTo(id: number, to: 0 | 1) {
    if (prefersReducedMotion()) return;
    let spring = presenceSprings.get(id);
    if (!spring) {
      spring = new SpringValue(1 - to, SPRING_LABEL_OPEN, 0.002);
      presenceSprings.set(id, spring);
    }
    spring.setTarget(to);
    ensureMotionLoop();
  }

  /** How far a row in transit shows (0 gone … 1 whole); null when it is not (or no longer) in transit. */
  function presenceOf(id: number): number | null {
    const spring = presenceSprings.get(id);
    if (!spring) return null;
    if (spring.atRest || Math.abs(spring.value - spring.target) < 0.005) {
      presenceSprings.delete(id);
      return null;
    }
    return Math.max(0, Math.min(1, spring.value));
  }

  /** After a frame's paint: forget the rings, labels and activities it didn't draw, so none comes back stale. */
  function pruneAfterPaint() {
    for (const key of [...joinScaleSprings.keys()]) if (!joinSeen.has(key)) joinScaleSprings.delete(key);
    joinSeen.clear();
    for (const id of [...labelSprings.keys()]) if (!labelSeen.has(id)) labelSprings.delete(id);
    labelSeen.clear();
    for (const key of [...ghostSprings.keys()]) if (!ghostSeen.has(key)) ghostSprings.delete(key);
    for (const key of [...ghostTo.keys()]) if (!ghostSeen.has(key)) ghostTo.delete(key);
    ghostSeen.clear();
    coords.prune();
  }

  function clearSprings() {
    stopMotionLoop();
    coords.clear();
    joinScaleSprings.clear();
    joinSeen.clear();
    labelSprings.clear();
    labelSeen.clear();
    ghostSprings.clear();
    ghostTo.clear();
    ghostSeen.clear();
    presenceSprings.clear();
  }

  return {
    coords,
    ensureMotionLoop,
    stopMotionLoop,
    joinScaleForNode,
    labelOpenFor,
    ghostDrawFor,
    ghostToward,
    ghostFadeFor,
    presenceTo,
    presenceOf,
    pruneAfterPaint,
    clearSprings,
  };
}
