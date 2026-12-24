<script setup lang="ts">
import { computed, onMounted, ref, watchPostEffect } from "vue";
import { useHomeReview } from "../../composables/useHomeReview";
import { clockRing, type ClockSkin } from "../../lib/review/clockSkin";
import { clockColours, paintClock } from "../../lib/review/paintClock";
import { activityTitle, arcClip, dialSegments } from "../../lib/review/dayDial";
import type { DaySummary } from "../../lib/review/daySummary";
import { formatLocalDate, formatMinutesToTime, minutesOfDay } from "../../lib/timeline/timeMath";

const props = defineProps<{ day: DaySummary; skin: ClockSkin; compact?: boolean; preview?: boolean }>();
const { now, select, filter, byId, matches, hovered, gaps, midnight, openGaps } = useHomeReview();

const minute = computed(() => Math.floor(minutesOfDay(now.value)));
const today = computed(() => props.day.date === formatLocalDate(now.value));
const segments = computed(() => dialSegments(props.day.activities, props.skin));
const ring = computed(() => clockRing(props.skin));
const empty = computed(() => openGaps.value.map((gap) => {
  const start = gap.from.abs - midnight.value;
  const end = gap.to.abs - midnight.value;
  const count = Math.max(1, Math.round((end - start) / 15));
  const { outer, width } = ring.value;
  return {
    gap,
    title: `Add activity · ${formatMinutesToTime(start)} – ${formatMinutesToTime(end)}`,
    clip: arcClip(start, end, outer - width, outer),
    dots: Array.from({ length: count }, (_, i) => (start + (i + 0.5) * (end - start) / count) / 4),
  };
}));

function muted(id: number) {
  const ao = byId.value.get(id);
  return filter.value != null && ao && !matches(ao);
}

// A fixed backing size keeps the dial sharp throughout the fold without
// redrawing the artwork for every pixel of scroll.
const canvas = ref<HTMLCanvasElement>();
const fontsReady = ref(false);
onMounted(async () => {
  await document.fonts.ready;
  fontsReady.value = true;
});

watchPostEffect(() => {
  const el = canvas.value;
  const ctx = el?.getContext("2d");
  if (!el || !ctx || !fontsReady.value) return;
  const side = props.preview || props.compact ? 240 : 720;
  el.width = el.height = side;
  ctx.translate(side / 2, side / 2);
  ctx.scale(side / 240, side / 240);
  const time = today.value || props.preview ? minute.value : null;
  paintClock(ctx, props.skin, time, !!props.compact, clockColours(getComputedStyle(el)));
});
</script>

<template>
  <div
    class="day-dial"
    :class="{ preview, orbit: skin === 'Orbit' }"
    :style="{ '--inset': 50 - ring.outer + '%', '--track': ring.width + 'cqw', '--middle': -ring.middle + 'cqw' }"
    :aria-hidden="preview || undefined"
    :role="preview ? undefined : 'group'"
    :aria-label="preview ? undefined : today ? '24 hour activity clock, ' + formatMinutesToTime(minute) : '24 hour activity clock'"
  >
    <component
      :is="preview ? 'span' : 'button'"
      v-for="entry in empty"
      :key="entry.gap.key"
      :type="preview ? undefined : 'button'"
      class="arc empty"
      :style="{ clipPath: entry.clip }"
      :aria-label="entry.title"
      :title="entry.title"
      @click="gaps?.fill(entry.gap)"
    >
      <i
        v-for="angle in entry.dots"
        :key="angle"
        :style="{ transform: 'translate(-50%, -50%) rotate(' + angle + 'deg) translateY(var(--middle))' }"
      />
    </component>
    <component
      :is="preview ? 'span' : 'button'"
      v-for="{ row, clip } in segments"
      :key="row.id"
      :type="preview ? undefined : 'button'"
      class="arc"
      :class="{ linked: hovered === row.id, muted: muted(row.id) }"
      :style="{ clipPath: clip, backgroundColor: row.colour || 'var(--color-text-muted)' }"
      :aria-label="activityTitle(row)"
      :title="activityTitle(row)"
      @pointerenter="hovered = row.id"
      @pointerleave="hovered = null"
      @focus="hovered = row.id"
      @blur="hovered = null"
      @click="select(row.id)"
    />
    <canvas ref="canvas" class="face" aria-hidden="true" />
  </div>
</template>

<style scoped>
.day-dial {
  position: relative;
  container-type: inline-size;
  aspect-ratio: 1;
  flex: none;
}
.day-dial::before {
  content: "";
  position: absolute;
  inset: var(--inset);
  border: var(--track) solid var(--clock-track);
  border-radius: 50%;
}
.orbit {
  --dot: var(--clock-type);
  isolation: isolate;
}
.orbit::after {
  content: "";
  position: absolute;
  z-index: -1;
  inset: 2%;
  border-radius: 50%;
  background: var(--clock-orbit);
}
.orbit::before {
  border-color: var(--clock-orbit-track);
}
.arc,
.face {
  position: absolute;
  inset: 0;
}
.face {
  width: 100%;
  height: 100%;
}
.preview,
.face {
  pointer-events: none;
  user-select: none;
}
.arc {
  transition: opacity var(--ed-fade-ms) ease;
  width: 100%;
  height: 100%;
  padding: 0;
  cursor: pointer;
}

.arc.muted {
  opacity: 0.2;
}

.empty {
  background: transparent;
}

.empty i {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 1.6%;
  height: 1.6%;
  border-radius: 50%;
  background: var(--dot, var(--color-text-muted));
}

.empty:hover {
  background: var(--color-bg);
}

.arc.linked,
.arc:focus-visible,
.arc:hover {
  opacity: 1;
  filter: brightness(0.72);
}

.arc:focus-visible {
  background-color: var(--color-text) !important;
}

</style>
