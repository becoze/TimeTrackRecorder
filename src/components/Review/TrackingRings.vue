<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { cubicBezier } from "../../lib/motion/cubicBezier";
import { arcClip } from "../../lib/review/dayDial";
import type { goalProgress } from "../../lib/review/trackingCalendar";
import { MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import AoMark from "../ui/AoMark.vue";

const props = defineProps<{
  progress: ReturnType<typeof goalProgress>;
  doing?: boolean;
  large?: boolean;
}>();
const { effectiveReduce } = useReduceMotion();
const filled = computed(() => props.progress.laps.reduce((sum, lap) => sum + lap, 0));
const shown = ref(filled.value);

// Keep the month still. Only the large illustration moves, from the last painted frame.
if (props.large) {
  const ease = cubicBezier(0.22, 1, 0.36, 1);
  watch([filled, effectiveReduce], ([end, reduce], _, cleanup) => {
    const start = shown.value;
    if (reduce || start === end) {
      shown.value = end;
      return;
    }
    const time = performance.now();
    function step(now: number) {
      const elapsed = (now - time) / 220;
      shown.value = elapsed >= 1 ? end : start + (end - start) * ease(elapsed);
      if (elapsed < 1) frame = requestAnimationFrame(step);
    }
    let frame = requestAnimationFrame(step);
    cleanup(() => cancelAnimationFrame(frame));
  });
}

const rings = computed(() => {
  const value = props.large ? shown.value : filled.value;
  return tracks.slice(0, value > 1 ? 2 : 1).map((track, i) => {
    const part = Math.min(1, value - i);
    const clip = part === 1 ? track.full : part && arcClip(0, part * MINUTES_PER_DAY, track.inner, track.outer, true);
    return { ...track, clip };
  });
});
const turn = computed(() => props.large && shown.value !== filled.value ? shown.value % 1 : props.progress.turn);
</script>

<script lang="ts">
// Both sizes share the same proportions. Cache the full annuli across every date.
const tracks = [[29, 37.5], [42, 46]].map(([inner, outer]) => ({
  inner, outer, full: arcClip(0, MINUTES_PER_DAY, inner, outer),
}));
</script>

<template>
  <span class="disc" :class="{ large }" aria-hidden="true">
    <template v-for="ring in rings" :key="ring.inner">
      <i v-if="ring.clip !== ring.full" class="track" :style="{ clipPath: ring.full }" />
      <i v-if="ring.clip" :style="{ clipPath: ring.clip }" />
    </template>
    <span v-if="doing" class="runner" :class="{ pulse: !effectiveReduce, outer: rings.length === 2 }"
      :style="{ transform: 'rotate(' + turn + 'turn)' }">
      <AoMark head kind="doing" :size="12" colour="var(--tracking-colour)" />
    </span>
  </span>
</template>

<style scoped>
.disc {
  position: absolute;
  inset: 0;
  margin: auto;
  width: var(--diameter);
  aspect-ratio: 1;
  pointer-events: none;
}
.disc i, .runner { position: absolute; inset: 0; }
.disc i { background-color: var(--tracking-colour); }
.disc .track { background-color: var(--track-colour, var(--color-border)); }
.runner .ao-mark {
  position: absolute;
  top: 16.75%;
  left: 50%;
  width: 26%;
  height: 26%;
  translate: -50% -50%;
  stroke: var(--color-surface);
  stroke-width: 1;
  paint-order: stroke;
}
.large .ao-mark { width: 18%; height: 18%; }
.outer .ao-mark { top: 6%; }
.pulse .ao-mark { animation: doing-pulse 1.6s ease-in-out infinite alternate; }
@keyframes doing-pulse {
  to { opacity: .5; }
}
</style>
