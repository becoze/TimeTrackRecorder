<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useActivities } from "../../composables/useActivities";
import { useHomeReview } from "../../composables/useHomeReview";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { useReviewDayMotion } from "../../composables/useReviewDayMotion";
import { editorMotionCssVars } from "../../lib/motion/editorMotion";
import { toastMotionCssVars } from "../../lib/motion/toastMotion";
import { activityRail } from "../../lib/review/activityRail";
import { activityTitle } from "../../lib/review/dayDial";
import { formatDuration } from "../../lib/review/daySummary";
import type { GapGhost } from "../../lib/timeline/gapGhosts";
import { formatMinutesToTime, MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import ActivityRail from "./ActivityRail.vue";
import Icon from "../ui/Icon.vue";
import EmptyState from "../ui/EmptyState.vue";

const { selectedId, loading } = useActivities();
const { summary, focusedDate, select, filter, hovered, gaps, midnight, openGaps, byId, matches, now } = useHomeReview();
const { effectiveReduce } = useReduceMotion();
const reviewTransition = useReviewDayMotion(focusedDate);
const rowMotion = toastMotionCssVars();
const motion = computed(() => ({ ...rowMotion, ...editorMotionCssVars(effectiveReduce.value) }));
const detailed = ref(false);
const list = ref<HTMLElement>();

function muted(id: number) {
  const ao = byId.value.get(id);
  return !!ao && !matches(ao) && selectedId.value !== id && hovered.value !== id;
}

function duration(gap: GapGhost) {
  return formatDuration(Math.floor(gap.to.abs) - gap.from.abs);
}

function range(gap: GapGhost) {
  return [gap.from, gap.to].map(s => formatMinutesToTime(Math.floor(s.abs - midnight.value))).join("–");
}

const journey = computed(() => activityRail(summary.value, byId.value, now.value, openGaps.value, midnight.value));

// Only a real change of rows should glide. A canvas drag or preview can hide gaps temporarily.
const moveRows = ref(false);
watch(() => summary.value.activities.map(row => row.id).join(","), async () => {
  if (effectiveReduce.value) return;
  moveRows.value = true;
  await nextTick();
  moveRows.value = false;
});

function leaveDay(el: Element) {
  el.setAttribute("inert", "");
}

watch(selectedId, () => {
  list.value?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: "nearest" });
}, { flush: "post" });
</script>

<template>
  <section class="journey" :class="{ detailed }" :style="motion" aria-label="Activities">
    <header>
      <h2>Activities</h2>
      <Transition name="filter" :css="!effectiveReduce">
        <button v-if="filter != null" type="button" class="filter" title="Clear filter" aria-label="Clear filter" @click="filter = null">
          <Icon name="filter" />
        </button>
      </Transition>
      <button type="button" :aria-pressed="detailed" :title="detailed ? 'Hide activity times' : 'Show activity times'"
        :aria-label="detailed ? 'Hide activity times' : 'Show activity times'" @click="detailed = !detailed">
        <Icon name="chevron" :class="{ up: detailed }" />
      </button>
    </header>
    <div class="days">
      <Transition :name="reviewTransition" :css="!effectiveReduce" @before-leave="leaveDay">
        <div :key="focusedDate" ref="list" class="day">
          <p v-if="loading">Loading…</p>
          <EmptyState v-else-if="!journey.routes.length">Nothing recorded for this day.</EmptyState>
          <ActivityRail v-else :rail="journey" :hovered="hovered" :muted="muted">
            <TransitionGroup tag="ol" name="toast" class="activity-list" :css="!effectiveReduce"
              :move-class="moveRows ? 'toast-move' : 'stay'"
              @pointerleave="hovered = null" @focusout="hovered = null">
              <li v-for="{ row, gap, before, beforeGap, to } in journey.routes" :key="row.id" :style="{ marginTop: before + 'px' }">
                <button type="button" class="activity-row" :aria-pressed="row.id === selectedId"
                  :class="{ linked: row.id === hovered, muted: muted(row.id), faint: hovered != null && row.id !== hovered }"
                  :title="activityTitle(row)" :aria-label="activityTitle(row) + (row.kind === 'doing' ? ' · Doing' : '')"
                  @pointerenter="hovered = row.id" @focus="hovered = row.id" @click="select(row.id)">
                  <span class="topic">
                    <span class="name">{{ row.topic || "Untitled" }}</span>
                    <span class="review-detail" :aria-hidden="!detailed">
                      <small>{{ row.start_time }}<template v-if="row.kind !== 'dot'">–<wbr>{{ row.kind === "doing" && to.minute < MINUTES_PER_DAY ? "Now" : row.end_time }}</template></small>
                    </span>
                  </span>
                  <span class="duration">{{ formatDuration(row.durationMinutes) }}</span>
                </button>
                <button v-if="gap" type="button" class="vacancy" :style="{ marginTop: beforeGap + 'px' }"
                  :title="'Add activity · ' + range(gap.ghost)" :aria-label="'Add activity · ' + range(gap.ghost) + ' · ' + duration(gap.ghost) + ' free'"
                  @pointerenter="hovered = null" @focus="hovered = null" @click="gaps?.fill(gap.ghost)">
                  <span class="topic">
                    <span class="offer"><span>{{ duration(gap.ghost) }} free</span><b>Add activity</b></span>
                    <span class="review-detail" :aria-hidden="!detailed"><small>{{ range(gap.ghost) }}</small></span>
                  </span>
                </button>
              </li>
            </TransitionGroup>
          </ActivityRail>
        </div>
      </Transition>
    </div>
  </section>
</template>

<style scoped src="../../styles/shared/review-day.css"></style>
<style scoped src="../../styles/shared/review-detail.css"></style>
<style scoped src="../../styles/shared/toast-card.css"></style>
<style scoped>
.journey {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: var(--u-2) var(--u-1) var(--u-1);
  container-type: inline-size;
}
header {
  display: flex;
  align-items: center;
  padding: 0 var(--u-1);
  margin-bottom: var(--u-1);
}
h2 {
  font-size: var(--size-section);
  line-height: var(--lh-section);
  font-weight: 700;
  margin: 0 auto 0 0;
}
button {
  display: flex;
  align-items: center;
  color: var(--color-text-muted);
  background: transparent;
  cursor: pointer;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  text-align: left;
  padding: var(--u-1);
}
button:hover, button.linked, button[aria-pressed="true"] {
  background: var(--color-bg);
}
button:focus-visible { outline-offset: -2px; }
button.filter { color: var(--color-mark); }
header .icon { transition: transform var(--ed-turn-ms) var(--ed-ease); }
.up { transform: rotate(180deg); }
.days {
  position: relative;
  min-height: 0;
  flex: 1;
  overflow: clip;
}
.day {
  height: 100%;
  overflow-y: auto;
  scrollbar-width: thin;
}
.activity-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  list-style: none;
  margin: 0;
  padding: 0;
}
/* Fade the new row in where the gap was, without flying across the previous activity. */
.toast-enter-from { transform: none; }
.toast-leave-active { display: none; }
.activity-row,
.filter-enter-active,
.filter-leave-active { transition: opacity var(--ed-fade-ms) var(--ed-ease); }
.filter-enter-from,
.filter-leave-to { opacity: 0; }
.activity-list button {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  width: 100%;
  gap: var(--u-1);
  min-height: calc(6 * var(--unit));
  padding-left: var(--rail);
  font-variant-numeric: tabular-nums;
}
.topic {
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.name {
  display: block;
  hyphens: auto;
  color: var(--color-text);
}
.linked .name, [aria-pressed="true"] .name, :focus-visible .name {
  -webkit-text-stroke: 0.38px;
}
.faint .name { color: var(--color-text-muted); }
.duration, small, .activity-list .vacancy {
  font-size: var(--size-label);
  line-height: var(--lh-label);
  color: var(--color-text-muted);
}
.duration { white-space: nowrap; }
small { overflow-wrap: normal; }
.activity-list .vacancy {
  min-height: var(--u-4);
  padding-block: calc(var(--unit) / 2);
  grid-template-columns: minmax(0, 1fr);
}
.offer { display: grid; }
.offer > * { grid-area: 1 / 1; align-self: center; }
.offer b { color: var(--color-text); visibility: hidden; }
.vacancy:is(:hover, :focus) .offer b { visibility: visible; }
.vacancy:is(:hover, :focus) .offer span { visibility: hidden; }
.muted { opacity: 0.48; }
@container (width < 232px) {
  header { padding: 0; }
  .activity-list button { padding-right: calc(var(--unit) / 2); gap: calc(var(--unit) / 2); }
}
@container (max-width: 174px) {
  h2 { font-size: var(--size-body); }
  header button { padding-inline: calc(var(--unit) / 2); }
  .activity-list button {
    grid-template-columns: minmax(0, 1fr);
    align-content: center;
    gap: 0;
    padding-right: 0;
  }
  .activity-list .vacancy { min-height: calc(5 * var(--unit)); }
}
@container (width < 140px) {
  .crowded .name { font-size: var(--size-label); }
}
</style>
