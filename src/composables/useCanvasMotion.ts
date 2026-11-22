// The canvas's motion loop (V3.4 T62 A13): it steps the one motion core (every activity's station
// coordinates, `lib/motion/aoMotion.ts`) and the join rings' size, and repaints while anything moves.
import { JOIN_SCALE_ACTIVE, type JunctionNode } from "../lib/timeline/junctionLayout";
import { createAoMotion } from "../lib/motion/aoMotion";
import { prefersReducedMotion, SPRING_JOIN, SpringValue } from "../lib/timeline/spring";

export type CanvasMotionHost = {
  onInvalidate: () => void;
};

/** A frame advances the join rings by at most this, s, like the core (B7a). */
const MAX_STEP_S = 1 / 30;

function joinNodeKey(node: JunctionNode): string {
  return `${node.lane}:${[...node.localIds].sort((a, b) => a - b).join("-")}`;
}

export function useCanvasMotion(host: CanvasMotionHost) {
  const coords = createAoMotion();
  const joinScaleSprings = new Map<string, SpringValue>();
  /** Join rings painted this frame; a ring not painted is forgotten (V3.4 T62 B8). */
  const joinSeen = new Set<string>();
  let motionRaf = 0;
  let lastMotionTs = 0;

  function stopMotionLoop() {
    if (motionRaf) {
      cancelAnimationFrame(motionRaf);
      motionRaf = 0;
    }
    lastMotionTs = 0;
  }

  function anyMotionActive(): boolean {
    if (coords.anyMoving()) return true;
    for (const s of joinScaleSprings.values()) {
      if (!s.atRest) return true;
    }
    return false;
  }

  /** TEMP (V3.4 T62 B7b, removed at T62's close): how long the last motion step took, ms. */
  let lastTickMs = 0;

  function tickMotion(now: number) {
    const started = performance.now();
    const dt = Math.min(lastMotionTs ? (now - lastMotionTs) / 1000 : 1 / 60, MAX_STEP_S);
    lastMotionTs = now;
    let moving = coords.step(dt);
    for (const s of joinScaleSprings.values()) {
      if (s.step(dt)) moving = true;
    }
    host.onInvalidate();
    lastTickMs = performance.now() - started;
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

  /** After a frame's paint: forget the rings and activities it didn't draw, so none comes back stale. */
  function pruneAfterPaint() {
    for (const key of [...joinScaleSprings.keys()]) if (!joinSeen.has(key)) joinScaleSprings.delete(key);
    joinSeen.clear();
    coords.prune();
  }

  function clearSprings() {
    stopMotionLoop();
    coords.clear();
    joinScaleSprings.clear();
    joinSeen.clear();
  }

  return {
    coords,
    ensureMotionLoop,
    stopMotionLoop,
    joinScaleForNode,
    pruneAfterPaint,
    lastTickMs: () => lastTickMs,
    clearSprings,
  };
}
