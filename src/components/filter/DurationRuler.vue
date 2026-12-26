<script setup lang="ts">
import { computed, ref } from "vue";
import {
  DURATION_MINUTE_CAP,
  DURATION_UNBOUNDED_SLOT,
} from "../../lib/filter/usageFilter";

const props = defineProps<{
  min: number | null;
  max: number | null;
}>();

const emit = defineEmits<{
  "update:min": [n: number | null];
  "update:max": [n: number | null];
}>();

const track = ref<HTMLElement | null>(null);
const dragging = ref<"min" | "max" | null>(null);

const minPos = computed(() => {
  const n = props.min;
  if (n == null || n <= 0) return 0;
  return Math.min(DURATION_MINUTE_CAP, n);
});

const maxPos = computed(() => {
  const n = props.max;
  if (n == null || n > DURATION_MINUTE_CAP) return DURATION_UNBOUNDED_SLOT;
  return Math.min(DURATION_MINUTE_CAP, Math.max(0, n));
});

function pct(n: number): string {
  return `${(n / DURATION_UNBOUNDED_SLOT) * 100}%`;
}

function valueFromX(clientX: number): number {
  const el = track.value;
  if (!el) return 0;
  const r = el.getBoundingClientRect();
  const t = (clientX - r.left) / Math.max(1, r.width);
  return Math.round(
    Math.min(DURATION_UNBOUNDED_SLOT, Math.max(0, t * DURATION_UNBOUNDED_SLOT)),
  );
}

function onDown(which: "min" | "max", e: PointerEvent) {
  dragging.value = which;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  apply(which, valueFromX(e.clientX));
}

function onMove(e: PointerEvent) {
  if (!dragging.value) return;
  apply(dragging.value, valueFromX(e.clientX));
}

function onUp() {
  dragging.value = null;
}

function step(which: "min" | "max", e: KeyboardEvent) {
  const value = which === "min" ? minPos.value : maxPos.value;
  const targets: Record<string, number> = {
    Home: 0, End: DURATION_UNBOUNDED_SLOT,
    ArrowLeft: value - 1, ArrowDown: value - 1, ArrowRight: value + 1, ArrowUp: value + 1,
  };
  if (!(e.key in targets)) return;
  e.preventDefault();
  apply(which, Math.max(0, targets[e.key]));
}

function apply(which: "min" | "max", raw: number) {
  if (which === "min") {
    const cap =
      props.max == null || props.max > DURATION_MINUTE_CAP
        ? DURATION_MINUTE_CAP
        : Math.min(DURATION_MINUTE_CAP, props.max);
    const n = Math.min(raw, cap);
    emit("update:min", n <= 0 ? null : n);
  } else {
    if (raw >= DURATION_UNBOUNDED_SLOT) {
      emit("update:max", null);
      return;
    }
    const floor = props.min == null || props.min <= 0 ? 0 : Math.max(0, props.min);
    emit("update:max", Math.max(raw, floor));
  }
}
</script>

<template>
  <div
    ref="track"
    class="ruler"
    @pointermove="onMove"
    @pointerup="onUp"
    @pointercancel="onUp"
  >
    <div class="rail" />
    <div
      class="fill"
      :style="{
        left: pct(Math.min(minPos, maxPos)),
        width: pct(Math.abs(maxPos - minPos)),
      }"
    />
    <button
      type="button"
      class="thumb"
      :style="{ left: pct(minPos) }"
      aria-label="Duration min"
      role="slider"
      :aria-valuenow="minPos"
      :aria-valuemax="Math.min(maxPos, DURATION_MINUTE_CAP)"
      @keydown="step('min', $event)"
      @pointerdown="onDown('min', $event)"
    />
    <button
      type="button"
      class="thumb"
      :style="{ left: pct(maxPos) }"
      aria-label="Duration max"
      role="slider"
      :aria-valuenow="maxPos"
      :aria-valuemin="minPos"
      :aria-valuemax="DURATION_UNBOUNDED_SLOT"
      :aria-valuetext="maxPos === DURATION_UNBOUNDED_SLOT ? 'No maximum' : String(maxPos)"
      @keydown="step('max', $event)"
      @pointerdown="onDown('max', $event)"
    />
  </div>
</template>

<style scoped>
.ruler {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  height: var(--u-3);
  touch-action: none;
}
.rail, .fill {
  position: absolute;
  top: calc(50% - 1px);
  height: 2px;
  border-radius: 999px;
  background: var(--color-accent);
}
.rail { inset-inline: 0; background: var(--color-border); }
.thumb {
  position: absolute;
  top: 0;
  display: grid;
  place-items: center;
  width: var(--u-3);
  height: var(--u-3);
  transform: translateX(-50%);
  border-radius: 50%;
  background: transparent;
  border: none;
  padding: 0;
  cursor: grab;
}
.thumb::before {
  content: "";
  width: var(--u-2);
  height: var(--u-2);
  border-radius: 50%;
  background: var(--color-surface);
  border: 2px solid var(--color-accent);
  box-sizing: border-box;
}
.thumb:hover::before { background: var(--color-border); }
.thumb:active { cursor: grabbing; }
.thumb:active::before { background: var(--color-accent); }
</style>
