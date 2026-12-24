import { prefersReducedMotion } from "../timeline/spring";

const DURATION_MS = 280;

// The preview's critically damped step, normalised to finish exactly on the station.
function remaining(t: number): number {
  return (1 + 5.5 * t) * Math.exp(-5.5 * t);
}
const tail = remaining(1);

/** Distance left to travel, in days. A new crossing or wheel step replaces the unfinished trip. */
export function createRailSlide(show: (offset: number) => void) {
  let frame: number | undefined;

  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    show(0);
  }

  function start(from: number) {
    if (!from || prefersReducedMotion()) return stop();
    if (frame !== undefined) cancelAnimationFrame(frame);
    const startTime = performance.now();
    show(from);
    function tick(now: number) {
      const t = Math.max(0, now - startTime) / DURATION_MS;
      if (t >= 1 || prefersReducedMotion()) return stop();
      show(from * (remaining(t) - tail) / (1 - tail));
      frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
  }

  return { start, stop };
}
