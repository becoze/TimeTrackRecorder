<script setup lang="ts">
import { computed } from "vue";
import { useHomeReview } from "../../composables/useHomeReview";
import { activityTitle, arcClip, dialSegments } from "../../lib/review/dayDial";
import type { DaySummary } from "../../lib/review/daySummary";
import { formatLocalDate, formatMinutesToTime, minutesOfDay } from "../../lib/timeline/timeMath";

const props = defineProps<{ day: DaySummary }>();
const { now, select, filter, byId, matches, hovered, gaps, midnight, openGaps } = useHomeReview();

const minute = computed(() => Math.floor(minutesOfDay(now.value)));
const today = computed(() => props.day.date === formatLocalDate(now.value));
const segments = computed(() => dialSegments(props.day.activities));
const empty = computed(() => openGaps.value.map((gap) => {
  const start = gap.from.abs - midnight.value;
  const end = gap.to.abs - midnight.value;
  const count = Math.max(1, Math.round((end - start) / 15));
  return {
    gap,
    title: `Add activity · ${formatMinutesToTime(start)} – ${formatMinutesToTime(end)}`,
    clip: arcClip(start, end, 42.8, 47.6),
    dots: Array.from({ length: count }, (_, i) => (start + (i + 0.5) * (end - start) / count) / 4),
  };
}));

function muted(id: number) {
  const ao = byId.value.get(id);
  return filter.value != null && ao && !matches(ao);
}
</script>

<template>
  <div
    class="day-dial"
    role="group"
    :aria-label="today ? '24 hour activity clock, ' + formatMinutesToTime(minute) : '24 hour activity clock'"
  >
    <button
      v-for="entry in empty"
      :key="entry.gap.key"
      type="button"
      class="arc empty"
      :style="{ clipPath: entry.clip }"
      :aria-label="entry.title"
      :title="entry.title"
      @click="gaps?.fill(entry.gap)"
    >
      <i
        v-for="angle in entry.dots"
        :key="angle"
        :style="{ transform: 'translate(-50%, -50%) rotate(' + angle + 'deg) translateY(-45.2cqw)' }"
      />
    </button>
    <button
      v-for="{ row, clip } in segments"
      :key="row.id"
      type="button"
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
    <div class="face" aria-hidden="true">
      <i v-for="i in 60" :key="i" class="tick" :style="{ transform: 'rotate(' + i * 6 + 'deg)' }" />
      <b class="top">00</b><b class="right">06</b><b class="bottom">12</b><b class="left">18</b>
      <template v-if="today">
        <i class="minute" :style="{ transform: 'rotate(' + (minute % 60) * 6 + 'deg)' }" />
        <i class="hour" :style="{ transform: 'rotate(' + minute / 4 + 'deg)' }"><i /></i>
        <i class="pin" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.day-dial {
  position: relative;
  container-type: inline-size;
  aspect-ratio: 1;
  flex: none;
  font-variant-numeric: tabular-nums;
}

/* The pale ring and all hands share the same square as the coloured arcs. */
.day-dial::before {
  content: "";
  position: absolute;
  inset: 2.4%;
  border: 4.8cqw solid color-mix(in srgb, var(--color-text-muted) 14%, var(--color-surface));
  border-radius: 50%;
}

.arc,
.face,
.tick,
.minute,
.hour {
  position: absolute;
  inset: 0;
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
  background: var(--color-text-muted);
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

.face {
  pointer-events: none;
  user-select: none;
}

.tick::before,
.minute::before,
.hour::before,
.hour::after,
.hour i,
.pin {
  content: "";
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  background: currentColor;
}

.tick::before {
  top: 13.2%;
  width: 0.59%;
  height: 1.9%;
}

.tick:nth-child(5n)::before {
  width: 1.6%;
  height: 3.85%;
}

.tick:nth-child(15n)::before {
  height: 5.2%;
}

.face b {
  --size-dial-hour: clamp(var(--size-body), 7.6cqw, var(--size-section));
  position: absolute;
  transform: translate(-50%, -50%);
  font-size: var(--size-dial-hour);
  line-height: 1;
}

.top { top: 25%; left: 50%; }
.right { top: 50%; left: 75%; }
.bottom { top: 75%; left: 50%; }
.left { top: 50%; left: 25%; }

.minute::before {
  top: 31.6%;
  width: 2.8%;
  height: 23%;
}

.hour::before {
  top: 1.9%;
  width: 1%;
  height: 34%;
  background: var(--color-mark);
}

.hour i {
  top: 15%;
  width: 5%;
  height: 5%;
  border-radius: 50%;
  background: var(--color-mark);
}

.hour::after {
  top: 33%;
  width: 4%;
  height: 21.6%;
}

.pin {
  top: 47%;
  width: 6%;
  height: 6%;
  border-radius: 50%;
  border: 1.5cqw solid currentColor;
  background: var(--color-mark);
}

/* The fine markings fade with the scroll itself. */
.face b,
.tick:not(:nth-child(5n)) {
  opacity: clamp(0, 1.5 - var(--across) * 2, 1);
}
</style>
