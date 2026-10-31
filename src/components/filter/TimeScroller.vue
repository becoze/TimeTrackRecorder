<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from "vue";
import {
  clampSpeed,
  COAST_RATE_PICKER,
  integrateCoast,
  VelocityTracker,
} from "../../lib/timeline/inertialCoast";
import {
  prefersReducedMotion,
  runSpringFrameLoop,
  SPRING_CAMERA,
  SpringValue,
} from "../../lib/timeline/spring";

const ITEM = 32;
const PAD = 2;

const props = defineProps<{
  minutes: number;
}>();

const emit = defineEmits<{
  "update:minutes": [n: number];
}>();

const hour = computed(() => Math.floor(props.minutes / 60) % 24);
const minute = computed(() => props.minutes % 60);

function onHour(h: number) {
  emit("update:minutes", h * 60 + minute.value);
}

function onMinute(m: number) {
  emit("update:minutes", hour.value * 60 + m);
}

function mod(n: number, m: number) {
  return ((n % m) + m) % m;
}

function setupWheel(
  count: number,
  read: () => number,
  write: (n: number) => void,
) {
  const offset = ref(read() * ITEM);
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
      out.push({ step, index: mod(step, count) });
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
      offset.value += step.delta;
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
    offset.value = startOffset + dy;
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
      offset.value = step * ITEM;
      write(mod(step, count));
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
    tone,
    onWheel,
    stopAnim,
  });
}

const hourWheel = setupWheel(24, () => hour.value, onHour);
const minuteWheel = setupWheel(60, () => minute.value, onMinute);

onUnmounted(() => {
  hourWheel.stopAnim();
  minuteWheel.stopAnim();
});
</script>

<template>
  <div class="scroller">
    <div
      class="win"
      @pointerdown="hourWheel.onDown"
      @pointermove="hourWheel.onMove"
      @pointerup="hourWheel.onUp"
      @pointercancel="hourWheel.onUp"
      @wheel="hourWheel.onWheel"
    >
      <div
        class="track"
        :style="{ transform: `translateY(${hourWheel.shift}px)` }"
      >
        <button
          v-for="slot in hourWheel.slots"
          :key="slot.step"
          type="button"
          class="num"
          :class="hourWheel.tone(slot.step)"
          @click="hourWheel.onClick(slot.step)"
        >
          {{ String(slot.index).padStart(2, "0") }}
        </button>
      </div>
    </div>
    <span class="colon">:</span>
    <div
      class="win"
      @pointerdown="minuteWheel.onDown"
      @pointermove="minuteWheel.onMove"
      @pointerup="minuteWheel.onUp"
      @pointercancel="minuteWheel.onUp"
      @wheel="minuteWheel.onWheel"
    >
      <div
        class="track"
        :style="{ transform: `translateY(${minuteWheel.shift}px)` }"
      >
        <button
          v-for="slot in minuteWheel.slots"
          :key="slot.step"
          type="button"
          class="num"
          :class="minuteWheel.tone(slot.step)"
          @click="minuteWheel.onClick(slot.step)"
        >
          {{ String(slot.index).padStart(2, "0") }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.scroller {
  display: flex;
  align-items: center;
  gap: 2px;
  background: var(--color-surface);
  color: var(--color-text);
  user-select: none;
}
.win {
  width: 3.25rem;
  height: calc(32px * 5);
  overflow: hidden;
  touch-action: none;
  cursor: ns-resize;
  /* Hard cut with a Line rule at each edge, not a fade (blueprint §6); inset, so the window keeps its height. */
  box-shadow:
    inset 0 1px 0 var(--color-border),
    inset 0 -1px 0 var(--color-border);
}
.track {
  display: flex;
  flex-direction: column;
}
.num {
  height: 32px;
  border: none;
  background: transparent;
  padding: 0;
  font: inherit;
  line-height: 32px;
  text-align: center;
  cursor: inherit;
  font-variant-numeric: tabular-nums;
}
.num.on {
  color: var(--color-text);
  font-weight: 700;
  font-size: var(--size-section);
}
.num.near {
  color: var(--color-text-muted);
  font-size: var(--size-body);
}
.num.far {
  color: color-mix(in srgb, var(--color-text-muted) 45%, transparent);
  font-size: var(--size-label);
}
.colon {
  width: 0.75rem;
  text-align: center;
  font-weight: 700;
  font-size: var(--size-section);
  color: var(--color-text);
}
</style>
