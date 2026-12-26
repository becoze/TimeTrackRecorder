<script setup lang="ts">
import { computed } from "vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { sharePercent } from "../../lib/review/daySummary";
import { goalProgress, type TrackingDay } from "../../lib/review/trackingCalendar";
import { spokenDate } from "../../lib/time/datePicker";
import Chevron from "../ui/Chevron.vue";
import Icon from "../ui/Icon.vue";
import TrackingRings from "./TrackingRings.vue";
import TrackingTimeline from "./TrackingTimeline.vue";

const props = defineProps<{
  date: string | null;
  label: string;
  day?: TrackingDay;
  counting: boolean;
  amount: string;
  target: string;
  value: number;
  goal: number;
}>();
defineEmits<{ close: []; navigate: [] }>();
const hint = "Double-click a calendar date to jump directly to it on the timeline.";
const { effectiveReduce } = useReduceMotion();
const progress = computed(() => goalProgress(props.value, props.goal, props.counting ? "count" : "duration"));
const percent = computed(() => sharePercent(props.value, props.goal) + "%");
</script>

<template>
  <section class="inspection" :class="{ still: effectiveReduce }" aria-label="Calendar details" @keydown.esc.stop="$emit('close')">
    <div class="card">
      <header>
        <strong>{{ date ? spokenDate(date) : "Select a date to view details." }}</strong>
        <button class="btn icon" type="button" aria-label="Close details" title="Close details" @click="$emit('close')"><Icon name="close" /></button>
      </header>
      <template v-if="date">
        <div class="totals" aria-live="polite" :aria-label="label">
          <div class="gauge">
            <TrackingRings large :progress="progress" :doing="!!day?.doing.length" />
            <strong :class="{ compact: percent.length > 4, long: percent.length > 5, wide: percent.length > 6 }">{{ percent }}</strong>
          </div>
          <div class="amount">
            <strong>{{ amount }}</strong>
            <span>Daily goal · {{ target }}</span>
          </div>
        </div>
        <TrackingTimeline v-if="day?.entries.length" :key="date" :entries="day.entries" :counting="counting" />
        <span v-else class="empty">No matching activities</span>
        <footer>
          <button type="button" class="btn icon hint" :aria-label="hint">
            <Icon name="info" />
            <span role="tooltip" class="surface-float">{{ hint }}</span>
          </button>
          <button type="button" class="btn emphasis" @click="$emit('navigate')">Navigate<Chevron dir="right" /></button>
        </footer>
      </template>
    </div>
  </section>
</template>

<style scoped src="../../styles/shared/card.css"></style>
<style scoped src="../../styles/shared/actions.css"></style>
<style scoped>
/* Keep the expansion outside the flex sizing that puts spare room above the calendar. */
.inspection {
  position: absolute;
  top: 100%;
  width: 100%;
  padding-top: var(--space);
}

/* Slide and reveal the card from its top edge. Keep the scroll area at its
    natural height so opening, closing and changing dates never move the grid. */
.details-fold-enter-active, .details-fold-leave-active {
  clip-path: inset(0);
  transition: transform 220ms var(--info-ease), clip-path 220ms var(--info-ease), opacity 220ms ease-out;
}
.details-fold-leave-active {
  transition-duration: 160ms;
  transition-timing-function: ease-in;
  pointer-events: none;
}
.details-fold-enter-from, .details-fold-leave-to {
  clip-path: inset(var(--u-2) 0 100%);
  transform: translateY(calc(-1 * var(--u-2)));
  opacity: 0;
}
.card {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--u-1);
  margin: 0;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
  container-type: inline-size;
}
header, .totals, footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--u-1);
}
header { font-size: var(--size-section); line-height: var(--lh-section); letter-spacing: -.025em; }
header .btn { --action-h: var(--u-4); }
.totals { justify-content: flex-start; gap: var(--u-2); }
.gauge {
  --diameter: 100%;
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: calc(12 * var(--unit));
  aspect-ratio: 1;
  font-size: var(--size-section);
}
.gauge .compact { font-size: var(--size-body); }
.gauge .long { font-size: var(--size-label); }
.gauge:has(.wide) { width: calc(14 * var(--unit)); }
.amount { display: grid; gap: var(--u-1); color: var(--color-text-muted); }
.amount strong {
  color: var(--color-text);
  font-size: var(--size-page);
  line-height: var(--lh-page);
  letter-spacing: -.04em;
}
@container (max-width: 280px) {
  header { font-size: var(--size-body); }
  .totals { gap: var(--u-1); }
  .gauge:not(:has(.long)) { width: calc(10 * var(--unit)); font-size: var(--size-body); }
  .gauge .compact { font-size: var(--size-label); }
  .amount strong { font-size: var(--size-title); line-height: var(--lh-title); }
}
.empty { text-align: center; padding: var(--pad) 0; color: var(--color-text-muted); }
footer { justify-content: flex-end; position: relative; margin-top: var(--u-1); }
.still :deep(.btn) { transition: none; }
.still :deep(.btn:active:enabled) { scale: 1; }
.hint span {
  position: absolute;
  inset: auto 0 calc(100% + var(--u-1)) auto;
  padding: var(--u-1);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  color: var(--color-text);
  text-align: left;
  font-weight: 400;
  z-index: 1;
  display: none;
}
.hint:is(:hover,:focus-visible) span { display: block; }
</style>
