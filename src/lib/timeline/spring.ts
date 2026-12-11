/** Underdamped mass–spring–damper for canvas settle / lane push (TTR motion style). */

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass: number;
}

/** Direct manip snap / lane push — fast settle, one small overshoot. */
export const SPRING_DIRECT: SpringConfig = {
  stiffness: 520,
  damping: 34,
  mass: 1,
};

/** Slightly softer neighbour slide. */
export const SPRING_LANE: SpringConfig = {
  stiffness: 420,
  damping: 28,
  mass: 1,
};

/** Joining-dot enlarge / settle — visible bounce, still one overshoot. */
export const SPRING_JOIN: SpringConfig = {
  stiffness: 380,
  damping: 16,
  mass: 1,
};

/** A canvas label opening and closing (V3.4 T69 Q58): quicker than a time change, no overshoot. */
export const SPRING_LABEL_OPEN: SpringConfig = {
  stiffness: 420,
  damping: 41,
  mass: 1,
};

/** Camera / day-pick zoom enter–exit. */
export const SPRING_CAMERA: SpringConfig = {
  stiffness: 280,
  damping: 26,
  mass: 1,
};

/** Month spiral deck settle (T11 Part 1). */
export const SPRING_CARD: SpringConfig = {
  stiffness: 340,
  damping: 28,
  mass: 1,
};

const REST_DIST = 0.35;
const REST_VEL = 0.15;
const MAX_DT = 1 / 30;

/** Settings “Reduce motion” — synced from useReduceMotion (T13). */
let settingsReduceMotion = false;

/** Called by the Settings store when the persisted toggle changes. */
export function setSettingsReduceMotion(on: boolean) {
  settingsReduceMotion = on;
}

/**
 * True when motion should be skipped (instant).
 * Settings “Reduce motion” OR OS prefers-reduced-motion (T13).
 */
export function prefersReducedMotion(): boolean {
  if (settingsReduceMotion) return true;
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export class SpringValue {
  value: number;
  velocity = 0;
  target: number;
  readonly config: SpringConfig;
  /** Distance at which the spring snaps to its target. Default suits card/index units. */
  readonly restDistance: number;

  constructor(
    initial: number,
    config: SpringConfig = SPRING_DIRECT,
    restDistance: number = REST_DIST,
  ) {
    this.value = initial;
    this.target = initial;
    this.config = config;
    this.restDistance = restDistance;
  }

  setTarget(target: number) {
    this.target = target;
  }

  /** Instant jump — used for reduce-motion and the dragged AO. */
  jump(target: number) {
    this.value = target;
    this.target = target;
    this.velocity = 0;
  }

  get atRest(): boolean {
    return (
      Math.abs(this.value - this.target) < this.restDistance &&
      Math.abs(this.velocity) < REST_VEL
    );
  }

  /**
   * Advance simulation. Returns true if still moving.
   * Clamps large dt so a paused window cannot fling values.
   */
  step(dtSeconds: number): boolean {
    if (this.atRest) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    const { stiffness, damping, mass } = this.config;
    let remaining = Math.min(Math.max(0, dtSeconds), 0.1);
    while (remaining > 0) {
      const dt = Math.min(remaining, MAX_DT);
      const force = -stiffness * (this.value - this.target) - damping * this.velocity;
      const accel = force / mass;
      this.velocity += accel * dt;
      this.value += this.velocity * dt;
      remaining -= dt;
    }
    if (this.atRest) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}

/** Drive one or more springs until all rest; calls onFrame each tick. */
export function runSpringFrameLoop(
  springs: SpringValue[],
  onFrame: () => void,
): () => void {
  let raf = 0;
  let last = performance.now();
  let cancelled = false;

  const tick = (now: number) => {
    if (cancelled) return;
    const dt = (now - last) / 1000;
    last = now;
    let moving = false;
    for (const s of springs) {
      if (s.step(dt)) moving = true;
    }
    onFrame();
    if (moving) {
      raf = requestAnimationFrame(tick);
    } else {
      raf = 0;
    }
  };

  raf = requestAnimationFrame(tick);
  return () => {
    cancelled = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
}

/** SPRING_CAMERA scroll used by Show on timeline, toolbar Now, and the group summary list. */
export function createCameraScroll(
  apply: (top: number) => void,
  current: () => number,
  /** Keeps a target in the page, so `by` never piles up past an end (V3.4 T77). */
  clamp: (top: number) => number = (top) => top,
) {
  let spring: SpringValue | null = null;
  let stopLoop: (() => void) | null = null;

  function stop() {
    if (stopLoop) {
      stopLoop();
      stopLoop = null;
    }
    spring = null;
  }

  function animateTo(target: number) {
    if (prefersReducedMotion()) {
      stop();
      apply(target);
      return;
    }
    if (!spring) {
      spring = new SpringValue(current(), SPRING_CAMERA);
    } else if (!stopLoop) {
      spring.value = current();
      spring.velocity = 0;
    }
    spring.setTarget(target);
    if (stopLoop) {
      stopLoop();
      stopLoop = null;
    }
    const active = spring;
    stopLoop = runSpringFrameLoop([active], () => {
      apply(active.value);
      if (active.atRest) stopLoop = null;
    });
  }

  /** Move by `delta` from where the scroll is going (a wheel notch, V3.4 T77 Q7): notches add up. */
  function by(delta: number) {
    const from = spring && stopLoop ? spring.target : current();
    animateTo(clamp(from + delta));
  }

  return { animateTo, by, stop };
}
