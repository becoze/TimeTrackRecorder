<script setup lang="ts">
import { computed } from "vue";
import { sharePercent } from "../../lib/review/daySummary";
import type { TrackingDay } from "../../lib/review/trackingCalendar";
import { spokenDate } from "../../lib/time/datePicker";
import Icon from "../ui/Icon.vue";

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
const groups = computed(() => [
  { label: "Doing", names: props.day?.doing },
  { label: "Continued from yesterday", names: props.day?.incoming },
  { label: "Continues into tomorrow", names: props.day?.outgoing },
].filter(group => group.names?.length));
const goals = computed(() => (props.value / props.goal).toLocaleString("en", { maximumFractionDigits: 2 }));
</script>

<template>
  <section class="inspection" aria-label="Calendar details" @keydown.esc.stop="$emit('close')">
    <div class="card">
      <header>
        <strong>{{ date ? spokenDate(date) : "Select a date to view details." }}</strong>
        <button class="icon-btn quiet" type="button" aria-label="Close details" @click="$emit('close')"><Icon name="close" /></button>
      </header>
      <template v-if="date">
        <strong class="name">{{ label }}</strong>
        <div class="totals">
          <span>{{ counting ? value : amount }} / {{ target }}</span>
          <strong>{{ sharePercent(value, goal) }}%</strong>
        </div>
        <span class="muted">{{ goals }} {{ value === goal ? "goal" : "goals" }}</span>
        <span v-if="!day">No matching activities.</span>
        <span v-else-if="!counting">{{ day.count }} matching {{ day.count === 1 ? "activity" : "activities" }}</span>
        <section v-for="group in groups" :key="group.label">
          <strong>{{ group.label }}</strong>
          <ul><li v-for="(name, index) in group.names" :key="index">{{ name }}</li></ul>
        </section>
        <footer>
          <button type="button" class="icon-btn quiet hint" :aria-label="hint">
            <Icon name="info" />
            <span role="tooltip" class="surface-float">{{ hint }}</span>
          </button>
          <button type="button" class="btn primary" @click="$emit('navigate')">Navigate</button>
        </footer>
      </template>
    </div>
  </section>
</template>

<style scoped src="../../styles/shared/card.css"></style>
<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped>
/* Keep the expansion outside the flex sizing that puts spare room above the calendar. */
.inspection {
  position: absolute;
  top: 100%;
  width: 100%;
  padding-top: var(--space);
}
.card {
  width: 100%;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--u-1);
  margin: 0;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}
header, .totals, footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--u-1);
}
header { font-size: var(--size-section); line-height: var(--lh-section); }
.icon-btn { flex: none; }
.name, .card > section, footer { margin-top: var(--u-1); }
.muted { color: var(--color-text-muted); }
ul { margin: 0; padding-left: var(--u-2); line-height: var(--lh-section); }
footer { justify-content: flex-end; position: relative; }
.hint span {
  position: absolute;
  inset: auto 0 calc(100% + var(--u-1)) auto;
  padding: var(--u-1);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  color: var(--color-text);
  text-align: left;
  display: none;
}
.hint:is(:hover,:focus-visible) span { display: block; }
</style>
