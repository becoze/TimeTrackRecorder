<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useActivities } from "../../composables/useActivities";
import { useHomeReview } from "../../composables/useHomeReview";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { useReviewDayMotion } from "../../composables/useReviewDayMotion";
import { editorMotionCssVars } from "../../lib/motion/editorMotion";
import { toastMotionCssVars } from "../../lib/motion/toastMotion";
import { formatDuration, type DayActivityRow } from "../../lib/review/daySummary";
import type { GapGhost } from "../../lib/timeline/gapGhosts";
import { formatMinutesToTime } from "../../lib/timeline/timeMath";
import AoMark from "../ui/AoMark.vue";
import Icon from "../ui/Icon.vue";
import EmptyState from "../ui/EmptyState.vue";

const { selectedId, loading } = useActivities();
const { summary, focusedDate, select, filter, hovered, gaps, midnight, openGaps, byId, matches } = useHomeReview();
const { effectiveReduce } = useReduceMotion();
const reviewTransition = useReviewDayMotion(focusedDate);
const rowMotion = toastMotionCssVars();
const motion = computed(() => ({ ...rowMotion, ...editorMotionCssVars(effectiveReduce.value) }));
const detailed = ref(false);
const list = ref<HTMLElement>();

function muted(row: DayActivityRow) {
  const ao = byId.value.get(row.id);
  return ao && !matches(ao) && selectedId.value !== row.id && hovered.value !== row.id;
}

function duration(gap: GapGhost) {
  return formatDuration(Math.floor(gap.to.abs) - gap.from.abs);
}

function range(gap: GapGhost) {
  return [gap.from, gap.to].map(s => formatMinutesToTime(Math.floor(s.abs - midnight.value))).join("–");
}

// The exact empty stretch follows the activity that ended it, even if others began inside it.
const journey = computed(() => {
  const rows = summary.value.activities;
  const following = new Map<number, GapGhost>();
  let i = 0;
  for (const gap of openGaps.value) {
    while (i < rows.length && rows[i].start_time <= formatMinutesToTime(gap.from.abs - midnight.value)) i++;
    if (i) following.set(rows[i - 1].id, gap);
  }
  return rows.map(row => ({ row, gap: following.get(row.id) }));
});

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
        aria-label="Show activity times" @click="detailed = !detailed">
        <Icon name="chevron" :class="{ up: detailed }" />
      </button>
    </header>
    <div class="days">
      <Transition :name="reviewTransition" :css="!effectiveReduce" @before-leave="leaveDay">
        <div :key="focusedDate" ref="list" class="day">
          <p v-if="loading">Loading…</p>
          <EmptyState v-else-if="!journey.length">Nothing recorded for this day.</EmptyState>
          <TransitionGroup v-else tag="ol" name="toast" class="activity-list" :css="!effectiveReduce"
            :move-class="moveRows ? 'toast-move' : 'stay'"
            @pointerleave="hovered = null" @focusout="hovered = null">
            <li v-for="{ row, gap } in journey" :key="row.id" :style="{ '--activity': row.colour || 'var(--color-text-muted)' }">
              <button type="button" class="activity-row" :aria-pressed="row.id === selectedId"
                :class="{ linked: row.id === hovered, muted: muted(row) }"
                :title="`${row.topic || 'Untitled'} · ${row.start_time}–${row.end_time} · ${formatDuration(row.durationMinutes)}`"
                @pointerenter="hovered = row.id" @focus="hovered = row.id" @click="select(row.id)">
                <span class="stop"><AoMark :colour="row.colour" :kind="row.kind" /></span>
                <span class="topic">{{ row.topic || "Untitled" }}
                  <span class="review-detail" :aria-hidden="!detailed"><small>{{ row.start_time }}–{{ row.end_time }}</small></span>
                </span>
                <span class="duration">{{ formatDuration(row.durationMinutes) }}</span>
              </button>
              <button v-if="gap" type="button" class="vacancy" :title="'Add activity · ' + range(gap)"
                @pointerenter="hovered = null" @click="gaps?.fill(gap)">
                <span class="stop"><Icon name="plus" /></span>
                <span class="topic">Add activity<span class="review-detail" :aria-hidden="!detailed"><small>{{ range(gap) }}</small></span></span>
                <span class="duration">{{ duration(gap) }}</span>
              </button>
            </li>
          </TransitionGroup>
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
  padding: var(--u-2) var(--u-1);
  container-type: inline-size;
}
header {
  display: flex;
  align-items: center;
  padding: 0 var(--u-1);
  margin-bottom: var(--u-2);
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
  width: 100%;
  gap: var(--u-1);
  min-height: calc(7 * var(--unit));
  font-variant-numeric: tabular-nums;
}
.stop {
  display: grid;
  place-items: center;
  flex: 0 0 var(--u-4);
  height: var(--u-4);
  border-radius: 50%;
  background: color-mix(in srgb, var(--activity) 9%, var(--color-surface));
  position: relative;
}
li:not(:last-child) .activity-row .stop::after,
.vacancy .stop::after {
  content: "";
  position: absolute;
  top: calc(100% + 2px);
  height: calc(2.5 * var(--unit));
  border-left: 2px solid var(--activity);
}
.vacancy { --activity: var(--color-text-muted); }
.vacancy .stop::after { border-left-style: dotted; }
.topic {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text);
}
.vacancy .topic { color: var(--color-mark); }
.duration, small {
  font-size: var(--size-label);
  color: var(--color-text-muted);
  white-space: nowrap;
}
.review-detail small { text-overflow: ellipsis; }
.muted { opacity: 0.48; }
@container (max-width: 210px) {
  header { padding: 0; margin-bottom: var(--u-1); }
  h2 { font-size: var(--size-body); }
  .activity-list button { min-height: calc(6 * var(--unit)); padding: var(--u-1) 0; }
  .stop { flex-basis: var(--u-3); height: var(--u-3); }
}
@container (max-width: 174px) {
  .activity-list button { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 0 var(--u-1); }
  .topic { width: 100%; }
  .stop { grid-row: 1 / span 2; }
  .duration { grid-column: 2; }
  .stop::after { display: none; }
  header button { padding-inline: calc(var(--unit) / 2); }
}
</style>
