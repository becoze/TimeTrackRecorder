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
  const joinScaleWasActive = new Map<string, boolean>();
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

  function tickMotion(now: number) {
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

  function joinScaleForNode(node: JunctionNode): number {
    const key = joinNodeKey(node);
    let spring = joinScaleSprings.get(key);
    if (!spring) {
      spring = new SpringValue(1, SPRING_JOIN);
      joinScaleSprings.set(key, spring);
    }
    const target = node.joiningActive ? JOIN_SCALE_ACTIVE : 1;
    const wasActive = joinScaleWasActive.get(key) === true;
    joinScaleWasActive.set(key, node.joiningActive);

    if (prefersReducedMotion()) {
      spring.jump(target);
      return target;
    }

    if (node.joiningActive && !wasActive) {
      spring.jump(1);
      spring.setTarget(JOIN_SCALE_ACTIVE);
      ensureMotionLoop();
      return spring.value;
    }

    spring.setTarget(target);
    if (!spring.atRest) ensureMotionLoop();
    return spring.value;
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
    joinScaleWasActive.clear();
  }

  return {
    getYSettle,
    abandonYSettleIfOther,
    clearYSettle,
    ensureMotionLoop,
    stopMotionLoop,
    spineXForId,
    joinScaleForNode,
    beginSettleToLane,
    beginYSettle,
    clearSprings,
  };
}
