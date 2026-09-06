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
      @pointerdown="onDown('min', $event)"
    />
    <button
      type="button"
      class="thumb"
      :style="{ left: pct(maxPos) }"
      aria-label="Duration max"
      @pointerdown="onDown('max', $event)"
    />
  </div>
</template>

<style scoped>
.ruler {
  position: relative;
  flex: 1 1 auto;
  min-width: 6rem;
  height: 22px;
  touch-action: none;
}
.rail {
  position: absolute;
  left: 0;
  right: 0;
  top: 10px;
  height: 3px;
  border-radius: 999px;
  background: var(--color-border);
}
.fill {
  position: absolute;
  top: 10px;
  height: 3px;
  border-radius: 999px;
  background: var(--color-accent);
}
.thumb {
  position: absolute;
  top: 3px;
  width: 16px;
  height: 16px;
  margin-left: -8px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  padding: 0;
  cursor: grab;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--color-text) 14%, transparent);
}
</style>
