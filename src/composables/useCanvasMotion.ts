import { JOIN_SCALE_ACTIVE, type JunctionNode } from "../lib/timeline/junctionLayout";
import { laneSpineX } from "../lib/timeline/canvasKit/laneGeometry";
import {
  prefersReducedMotion,
  SPRING_DIRECT,
  SPRING_JOIN,
  SPRING_LANE,
  SpringValue,
} from "../lib/timeline/spring";

export type YSettleState = {
  id: number;
  startSpring: SpringValue;
  endSpring: SpringValue;
  commitStartAbs: number;
  commitEndAbs: number;
  originStartAbs: number;
  originEndAbs: number;
  /** Station columns from a sideways drop, saved with the span in one write (V3.4 T62). */
  columns?: { startCol: number; endCol: number };
  /** Save is in flight; paint keeps the commit span until the row matches. */
  persisting: boolean;
};

export type CanvasMotionHost = {
  onInvalidate: () => void;
  persistYSettle: (settled: YSettleState) => void | Promise<void>;
  getManipId: () => number | null;
  getManipPreviewSpineX: () => number | null;
};

function joinNodeKey(node: JunctionNode): string {
  return `${node.lane}:${[...node.localIds].sort((a, b) => a - b).join("-")}`;
}

export function useCanvasMotion(host: CanvasMotionHost) {
  const laneSpineSprings = new Map<number, SpringValue>();
  const joinScaleSprings = new Map<string, SpringValue>();
  /** Join rings painted this frame; a ring not painted is forgotten (V3.4 T62 B8). */
  const joinSeen = new Set<string>();
  let ySettle: YSettleState | null = null;
  let motionRaf = 0;
  let lastMotionTs = 0;

  function getYSettle(): YSettleState | null {
    return ySettle;
  }

  function abandonYSettleIfOther(id: number) {
    if (!ySettle || ySettle.id === id || ySettle.persisting) return;
    const abandoned = ySettle;
    ySettle = null;
    void host.persistYSettle(abandoned);
  }

  function clearYSettle() {
    if (ySettle?.persisting) return;
    ySettle = null;
  }

  function ensureLaneSpring(aoId: number, initialX: number): SpringValue {
    let s = laneSpineSprings.get(aoId);
    if (!s) {
      s = new SpringValue(initialX, SPRING_LANE);
      laneSpineSprings.set(aoId, s);
    }
    return s;
  }

  function stopMotionLoop() {
    if (motionRaf) {
      cancelAnimationFrame(motionRaf);
      motionRaf = 0;
    }
    lastMotionTs = 0;
  }

  function anyMotionActive(): boolean {
    if (ySettle) return true;
    for (const s of laneSpineSprings.values()) {
      if (!s.atRest) return true;
    }
    for (const s of joinScaleSprings.values()) {
      if (!s.atRest) return true;
    }
    return false;
  }

  /** TEMP (V3.4 T62 B7b, removed at T62's close): how long the last motion step took, ms. */
  let lastTickMs = 0;

  function tickMotion(now: number) {
    const started = performance.now();
    const dt = lastMotionTs ? (now - lastMotionTs) / 1000 : 1 / 60;
    lastMotionTs = now;
    let moving = false;

    if (ySettle && !ySettle.persisting) {
      const a = ySettle.startSpring.step(dt);
      const b = ySettle.endSpring.step(dt);
      if (a || b) moving = true;
      else {
        const settled = ySettle;
        settled.persisting = true;
        void (async () => {
          try {
            await host.persistYSettle(settled);
          } finally {
            if (ySettle === settled) {
              ySettle = null;
              host.onInvalidate();
            }
          }
        })();
      }
    }

    for (const s of laneSpineSprings.values()) {
      if (s.step(dt)) moving = true;
    }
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

  function spineXForId(aoId: number, lane: number, animated = true): number {
    if (host.getManipId() === aoId) {
      const preview = host.getManipPreviewSpineX();
      if (preview != null) return preview;
    }
    const target = laneSpineX(lane);
    if (!animated) return target;
    const spring = ensureLaneSpring(aoId, target);
    if (prefersReducedMotion() || host.getManipId() === aoId) {
      spring.jump(target);
      return target;
    }
    spring.setTarget(target);
    if (!spring.atRest) ensureMotionLoop();
    return spring.value;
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

  /** After a frame's paint: forget the rings it didn't paint (they vanished), so none comes back stale. */
  function pruneJoinScales() {
    for (const key of [...joinScaleSprings.keys()]) if (!joinSeen.has(key)) joinScaleSprings.delete(key);
    joinSeen.clear();
  }

  function beginSettleToLane(
    aoId: number,
    fromSpineX: number,
    toLane: number,
  ) {
    const toSpineX = laneSpineX(toLane);
    if (Math.abs(toSpineX - fromSpineX) < 2) {
      ensureLaneSpring(aoId, toSpineX).jump(toSpineX);
      return;
    }
    if (prefersReducedMotion()) {
      ensureLaneSpring(aoId, toSpineX).jump(toSpineX);
      return;
    }
    const spring = ensureLaneSpring(aoId, fromSpineX);
    spring.jump(fromSpineX);
    spring.setTarget(toSpineX);
    ensureMotionLoop();
  }

  function beginYSettle(args: {
    id: number;
    previewStartAbs: number;
    previewEndAbs: number;
    commitStartAbs: number;
    commitEndAbs: number;
    originStartAbs: number;
    originEndAbs: number;
    columns?: { startCol: number; endCol: number };
  }) {
    ySettle = {
      id: args.id,
      startSpring: new SpringValue(args.previewStartAbs, SPRING_DIRECT),
      endSpring: new SpringValue(args.previewEndAbs, SPRING_DIRECT),
      commitStartAbs: args.commitStartAbs,
      commitEndAbs: args.commitEndAbs,
      originStartAbs: args.originStartAbs,
      originEndAbs: args.originEndAbs,
      columns: args.columns,
      persisting: false,
    };
    ySettle.startSpring.setTarget(args.commitStartAbs);
    ySettle.endSpring.setTarget(args.commitEndAbs);
    ensureMotionLoop();
  }

  function clearSprings() {
    stopMotionLoop();
    ySettle = null;
    laneSpineSprings.clear();
    joinScaleSprings.clear();
    joinSeen.clear();
  }

  return {
    getYSettle,
    abandonYSettleIfOther,
    clearYSettle,
    ensureMotionLoop,
    stopMotionLoop,
    spineXForId,
    joinScaleForNode,
    pruneJoinScales,
    lastTickMs: () => lastTickMs,
    beginSettleToLane,
    beginYSettle,
    clearSprings,
  };
}
