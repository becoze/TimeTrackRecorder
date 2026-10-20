import { railLoadIn, railSlotLoadIn, railSlotLoadInDurationMs } from "../../motion/railLoadIn";
import { prefersReducedMotion } from "../spring";

export type LoadInSlot = { opacity: number; dy: number };

/** One painted day of the grid: its index on the axis and its top in viewport pixels. */
export type GridDay = { index: number; top: number };

const SHOWN: LoadInSlot = { opacity: 1, dy: 0 };

/**
 * Frozen `key` → stagger index for the hour labels in view (top → bottom), taken under the
 * live zoom and scroll so the keys match paint.
 */
export function buildLoadInRoster(opts: {
  days: GridDay[];
  hourH: number;
  step: number;
  cssH: number;
  labelKey: (dayIndex: number, hour: number) => string;
}): Map<string, number> {
  const entries: { key: string; y: number }[] = [];
  for (const day of opts.days) {
    for (let hour = 0; hour < 24; hour += opts.step) {
      const y = day.top + hour * opts.hourH;
      if (y < -64 || y > opts.cssH + 64) continue;
      entries.push({ key: opts.labelKey(day.index, hour), y });
    }
  }
  entries.sort((a, b) => a.y - b.y || a.key.localeCompare(b.key));
  return new Map(entries.map((e, i) => [e.key, i]));
}

/**
 * Axis hour-label load-in (Settings → Home, day-pick exit): discrete top → bottom slots like
 * the day rail. Keys outside the roster stay hidden until the load-in ends (no flash).
 */
export function createAxisLoadIn() {
  let roster: Map<string, number> | null = null;
  let active = false;
  let startMs = 0;
  let untilMs = 0;

  function stop() {
    active = false;
    roster = null;
  }

  return {
    isActive: () => active,
    stop,
    start(next: Map<string, number>) {
      roster = next;
      startMs = performance.now();
      untilMs = startMs + railSlotLoadInDurationMs(next.size);
      active = true;
    },
    slot(key: string): LoadInSlot {
      if (!active || prefersReducedMotion()) return SHOWN;
      const now = performance.now();
      if (now >= untilMs) {
        stop();
        return SHOWN;
      }
      if (!roster) return SHOWN;
      const index = roster.get(key);
      if (index === undefined) return { opacity: 0, dy: -railLoadIn.neighbourTravelPx };
      return railSlotLoadIn(index, now - startMs);
    },
  };
}
