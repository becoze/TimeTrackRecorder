import {
  runSpringFrameLoop,
  SPRING_CARD,
  SpringValue,
} from "./spring";

/**
 * UIScrollView-style coast.
 * Rate is the fraction of speed kept after one millisecond
 * (normal 0.998, picker 0.990).
 */

/** Page / timeline flick. A firm flick glides for about a second, then a long tail. */
export const COAST_RATE_PAGE = 0.998;
/** Picker flick. Visible glide is about a fifth of a second. */
export const COAST_RATE_PICKER = 0.99;

/** Stillness after a day-rail coast before the zoom-back. */
export const DAY_PICK_DWELL_MS = 300;

const VELOCITY_WINDOW_MS = 100;
const WHEEL_BURST_MS = 80;

/** Cancel a pending animation frame (0 = none); returns 0, the "no frame" id. */
function cancelFrame(raf: number): 0 {
  if (raf) cancelAnimationFrame(raf);
  return 0;
}

export function clampSpeed(speed: number, cap: number): number {
  if (speed > cap) return cap;
  if (speed < -cap) return -cap;
  return speed;
}

/** Integrate v(t) = v0 * rate^t. `rate` is per millisecond. */
export function integrateCoast(
  velocity: number,
  rate: number,
  dtMs: number,
): { velocity: number; delta: number } {
  const dt = Math.min(34, Math.max(0, dtMs));
  if (dt === 0 || velocity === 0) return { velocity, delta: 0 };
  const ln = Math.log(rate);
  const factor = Math.pow(rate, dt);
  const delta = (velocity * (factor - 1)) / ln;
  return { velocity: velocity * factor, delta };
}

/** Speed from the last ~100ms of a gesture, in value-units per millisecond. */
export class VelocityTracker {
  private samples: { t: number; v: number }[] = [];

  note(value: number, now = performance.now()) {
    this.samples.push({ t: now, v: value });
    this.trim(now);
  }

  velocity(now = performance.now()): number {
    this.trim(now);
    const s = this.samples;
    if (s.length < 2) return 0;
    const dt = s[s.length - 1].t - s[0].t;
    if (dt < 8) return 0;
    return (s[s.length - 1].v - s[0].v) / dt;
  }

  clear() {
    this.samples.length = 0;
  }

  private trim(now: number) {
    const cutoff = now - VELOCITY_WINDOW_MS;
    while (this.samples.length && this.samples[0].t < cutoff) {
      this.samples.shift();
    }
  }
}

export interface ReleaseCoast {
  /** Stop a glide and drop the pending commit. */
  cancel: () => void;
  /**
   * Release or wheel-end. `speed` is units per ms.
   * Reduce motion, or a speed under the stop threshold, waits `dwellMs` then commits.
   */
  fling: (speed: number) => void;
  dispose: () => void;
}

/**
 * Glide, then a stillness wait, then commit.
 * A grab (`cancel`) during the glide or the wait drops the commit.
 */
export function createReleaseCoast(opts: {
  rate: number;
  stopSpeed: number;
  speedCap: number;
  dwellMs: number;
  /** Return false when the value could not move (hit an end). */
  applyDelta: (delta: number) => boolean;
  onCommit: () => void;
  reducedMotion: () => boolean;
}): ReleaseCoast {
  let velocity = 0;
  let raf = 0;
  let last = 0;
  let dwell: ReturnType<typeof setTimeout> | null = null;
  let dead = false;

  function clearDwell() {
    if (dwell) {
      clearTimeout(dwell);
      dwell = null;
    }
  }

  function stopCoast() {
    raf = cancelFrame(raf);
    velocity = 0;
  }

  function armDwell() {
    if (dead) return;
    clearDwell();
    dwell = setTimeout(() => {
      dwell = null;
      if (!dead) opts.onCommit();
    }, opts.dwellMs);
  }

  function frame(now: number) {
    raf = 0;
    if (dead) return;
    const dt = last === 0 ? 16 : now - last;
    last = now;
    const step = integrateCoast(velocity, opts.rate, dt);
    velocity = step.velocity;
    const moved = opts.applyDelta(step.delta);
    if (!moved || Math.abs(velocity) < opts.stopSpeed) {
      velocity = 0;
      armDwell();
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function fling(speed: number) {
    stopCoast();
    clearDwell();
    if (dead) return;
    if (opts.reducedMotion() || Math.abs(speed) < opts.stopSpeed) {
      armDwell();
      return;
    }
    velocity = clampSpeed(speed, opts.speedCap);
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }

  return {
    cancel() {
      stopCoast();
      clearDwell();
    },
    fling,
    dispose() {
      dead = true;
      stopCoast();
      clearDwell();
    },
  };
}

export function wheelDeltaPixels(e: WheelEvent, pageHeight: number, lineHeight = 16): number {
  if (e.deltaMode === 1) return e.deltaY * lineHeight;
  if (e.deltaMode === 2) return e.deltaY * pageHeight;
  return e.deltaY;
}

/** Station Sign accumulates every wheel or touchpad event. Only line-mode deltas are scaled first. */
export function homeWheelTravel(e: WheelEvent): number {
  return wheelDeltaPixels(e, 1, 34) * 1.2;
}

/**
 * Canvas wheel coast. Each tick moves immediately.
 * A burst keeps the sampled speed; one notch adds a short glide of about the same size.
 */
export function createScrollCoast(opts: {
  rate?: number;
  speedCap?: number;
  stopSpeed?: number;
  getTop: () => number;
  setTop: (top: number) => void;
  getMax: () => number;
  blocked?: () => boolean;
}) {
  const rate = opts.rate ?? COAST_RATE_PAGE;
  const speedCap = opts.speedCap ?? 2.5;
  const stopSpeed = opts.stopSpeed ?? 0.02;
  const tracker = new VelocityTracker();
  let velocity = 0;
  let raf = 0;
  let lastFrame = 0;
  let lastInput = 0;

  function stop() {
    raf = cancelFrame(raf);
    velocity = 0;
  }

  function clampTop(top: number): number {
    return Math.min(opts.getMax(), Math.max(0, top));
  }

  function frame(now: number) {
    raf = 0;
    if (opts.blocked?.()) {
      stop();
      return;
    }
    const dt = lastFrame === 0 ? 16 : now - lastFrame;
    lastFrame = now;
    const step = integrateCoast(velocity, rate, dt);
    velocity = step.velocity;
    const cur = opts.getTop();
    let next = cur + step.delta;
    const max = opts.getMax();
    if (next <= 0 || next >= max) {
      next = Math.min(max, Math.max(0, next));
      velocity = 0;
    }
    if (Math.abs(next - cur) > 0.01) opts.setTop(next);
    if (velocity === 0 || Math.abs(velocity) < stopSpeed) {
      velocity = 0;
      return;
    }
    raf = requestAnimationFrame(frame);
  }

  function start(speed: number) {
    stop();
    if (Math.abs(speed) < stopSpeed) return;
    velocity = clampSpeed(speed, speedCap);
    lastFrame = performance.now();
    raf = requestAnimationFrame(frame);
  }

  return {
    stop,
    wheel(deltaPx: number, now = performance.now()) {
      if (opts.blocked?.()) {
        stop();
        return;
      }
      const applied = clampTop(opts.getTop() + deltaPx);
      opts.setTop(applied);
      tracker.note(applied, now);
      const gap = lastInput === 0 ? WHEEL_BURST_MS + 1 : now - lastInput;
      lastInput = now;
      const sampled = gap > WHEEL_BURST_MS ? 0 : tracker.velocity();
      // One notch: glide about as far as the notch itself (v ≈ px * -ln(rate)).
      const impulse = gap > WHEEL_BURST_MS ? deltaPx * -Math.log(rate) : 0;
      start(sampled !== 0 ? sampled : impulse);
    },
    dispose() {
      stop();
      tracker.clear();
    },
  };
}

/**
 * Slide the day numeral onto the pointer during zoom-back.
 * Offset is a fraction of one day. The shared card rest (0.35) is ~8 hours,
 * which snapped every aim near noon. Stop within about 15 minutes instead.
 * Stays at 0 after the spring so the live hour offset cannot flash back.
 * `cancel` returns the rail to the live offset (a new grab).
 */
const RAIL_RECENTER_REST = 15 / 1440;
export function createRailRecenter(
  onChange: (value: number, active: boolean) => void,
) {
  let active = false;
  let value = 0;
  let spring: SpringValue | null = null;
  let stopLoop: (() => void) | null = null;

  function publish() {
    onChange(value, active);
  }

  function stopMotion() {
    if (stopLoop) {
      stopLoop();
      stopLoop = null;
    }
    spring = null;
  }

  return {
    begin(from: number, reducedMotion: boolean) {
      stopMotion();
      active = true;
      if (reducedMotion || Math.abs(from) < RAIL_RECENTER_REST) {
        value = 0;
        publish();
        return;
      }
      value = from;
      const current = new SpringValue(from, SPRING_CARD, RAIL_RECENTER_REST);
      current.setTarget(0);
      spring = current;
      publish();
      stopLoop = runSpringFrameLoop([current], () => {
        if (spring !== current) return;
        value = current.atRest ? 0 : current.value;
        if (current.atRest) {
          spring = null;
          stopLoop = null;
        }
        publish();
      });
    },
    cancel() {
      stopMotion();
      active = false;
      value = 0;
      publish();
    },
    dispose() {
      stopMotion();
      active = false;
      value = 0;
    },
  };
}

/** A wheel delta this big or more (pixels) is a notch: Windows sends 100 a notch, a touchpad much less (V3.4 T77 Q7). */
const WHEEL_NOTCH_MIN_PX = 50;
/** A notch travels about twice its delta, as the old jump and its glide did (V3.4 T77 Q8). */
export const WHEEL_NOTCH_TRAVEL = 2;

/** A mouse wheel's notch (lines, pages, or a big pixel step), not a touchpad's stream. */
export function isWheelNotch(e: Pick<WheelEvent, "deltaMode" | "deltaY">, minPixels = WHEEL_NOTCH_MIN_PX): boolean {
  return e.deltaMode !== 0 || Math.abs(e.deltaY) >= minPixels;
}
