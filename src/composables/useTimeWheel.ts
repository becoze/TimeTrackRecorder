// One looping number wheel (moved unchanged from filter/TimeScroller.vue in V3.4 T52; ONE-1): drag
// with inertia, wheel scroll, click a row, all settling on a spring; `nudge` adds the arrow keys.
// Rows are `row` px tall (32, or 40 on a station, V3.4 T59 S1.1); `PAD` rows show on each side of
// the picked one.
import { computed, reactive, ref, watch } from "vue";
import {
  clampSpeed,
  COAST_RATE_PICKER,
  integrateCoast,
  VelocityTracker,
} from "../lib/timeline/inertialCoast";
import {
  prefersReducedMotion,
  runSpringFrameLoop,
  SPRING_CAMERA,
  SpringValue,
} from "../lib/timeline/spring";

/** Today's row (the field pickers'). */
const ROW = 32;
const PAD = 2;

function mod(n: number, m: number) {
  return ((n % m) + m) % m;
}

export function useTimeWheel(
  count: number,
  read: () => number,
  write: (n: number) => void,
  row = ROW,
  bounded = false,
) {
  const ITEM = row;
  const offset = ref(read() * ITEM);
  const bound = (v: number) => bounded ? Math.max(0, Math.min((count - 1) * ITEM, v)) : v;
  let dragging = false;
  let moved = false;
  let startY = 0;
  let startOffset = 0;
  let raf = 0;
  let stopSpring: (() => void) | null = null;
  const tracker = new VelocityTracker();

  const slots = computed(() => {
    const base = Math.floor(offset.value / ITEM);
    const out: { step: number; index: number }[] = [];
    for (let i = -(PAD + 1); i <= PAD + 1; i++) {
      const step = base + i;
      out.push({ step, index: bounded && (step < 0 || step >= count) ? -1 : mod(step, count) });
    }
    return out;
  });

  const shift = computed(() => {
    const base = Math.floor(offset.value / ITEM);
    const frac = offset.value - base * ITEM;
    return -(ITEM + frac);
  });

  watch(read, (v) => {
    if (dragging || raf || stopSpring) return;
    if (mod(Math.round(offset.value / ITEM), count) === v) return;
    offset.value = v * ITEM;
  });

  function stopAnim() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    stopSpring?.();
    stopSpring = null;
  }

  function springTo(target: number) {
    stopAnim();
    target = bound(target);
    const index = mod(Math.round(target / ITEM), count);
    if (prefersReducedMotion()) {
      offset.value = target;
      write(index);
      return;
    }
    const spring = new SpringValue(offset.value, SPRING_CAMERA);
    spring.setTarget(target);
    stopSpring = runSpringFrameLoop([spring], () => {
      offset.value = spring.value;
      if (!spring.atRest) return;
      stopSpring = null;
      offset.value = target;
      write(index);
    });
  }

  function coast(speed: number) {
    stopAnim();
    if (prefersReducedMotion() || Math.abs(speed) < 0.02) {
      springTo(Math.round(offset.value / ITEM) * ITEM);
      return;
    }
    let v = clampSpeed(speed, 1.6);
    let last = performance.now();
    const tick = (now: number) => {
      const step = integrateCoast(v, COAST_RATE_PICKER, now - last);
      last = now;
      v = step.velocity;
      offset.value = bound(offset.value + step.delta);
      if (Math.abs(v) < 0.03) {
        raf = 0;
        springTo(Math.round(offset.value / ITEM) * ITEM);
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }

  function onDown(e: PointerEvent) {
    stopAnim();
    dragging = true;
    moved = false;
    startY = e.clientY;
    startOffset = offset.value;
    tracker.clear();
    tracker.note(offset.value);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function onMove(e: PointerEvent) {
    if (!dragging) return;
    const dy = startY - e.clientY;
    if (Math.abs(dy) > 3) moved = true;
    offset.value = bound(startOffset + dy);
    tracker.note(offset.value);
  }

  function onUp() {
    if (!dragging) return;
    dragging = false;
    if (!moved) return;
    coast(tracker.velocity());
  }

  function onClick(step: number) {
    if (moved) {
      moved = false;
      return;
    }
    springTo(step * ITEM);
  }

  /** One row up (-1) or down (+1), as the arrow keys move it. */
  function nudge(dir: 1 | -1) {
    springTo((Math.round(offset.value / ITEM) + dir) * ITEM);
  }

  function tone(step: number) {
    const dist = Math.abs(step * ITEM - offset.value) / ITEM;
    if (dist < 0.5) return "on";
    if (dist < 1.5) return "near";
    return "far";
  }

  function onWheel(e: WheelEvent) {
    e.preventDefault();
    if (prefersReducedMotion()) {
      const dir = e.deltaY > 0 ? 1 : -1;
      const step = Math.round(offset.value / ITEM) + dir;
      springTo(step * ITEM);
      return;
    }
    coast(Math.max(-1.6, Math.min(1.6, e.deltaY * 0.012)));
  }

  return reactive({
    slots,
    shift,
    onDown,
    onMove,
    onUp,
    onClick,
    nudge,
    tone,
    onWheel,
    stopAnim,
  });
}
