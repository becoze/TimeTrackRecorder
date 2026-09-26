<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useActivities } from "../composables/useActivities";
import { useReduceMotion } from "../composables/useReduceMotion";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { listLiveGroups, listLiveMembers } from "../lib/db/groups";
import { insertGroupOnHome } from "../lib/timeline/insertPlan";
import { groupSpanMinutes } from "../lib/timeline/planMath";
import { formatRelStamp } from "../lib/timeline/relAxis";
import { utcIsoToLocalParts } from "../lib/timeline/aoInterval";
import InsertPlanOverlay from "../components/Editor/InsertPlanOverlay.vue";
import {
  buildDaySummary,
  formatDuration,
  sharePercent,
  type DaySummary,
} from "../lib/review/daySummary";
import { formatWeekdayShort } from "../lib/timeline/timeMath";

const REVIEW_TRAVEL_PX = 20;
const REVIEW_ENTER_MS = 240;
const REVIEW_LEAVE_MS = 160;

const { activities, loading, refresh, select } = useActivities();
const { focusedDate, animateJumpToDate } = useTimelineViewport();
const { effectiveReduce } = useReduceMotion();

onMounted(() => {
  void refresh();
});

/** later = fade+up; earlier = fade+down */
const dayDir = ref<"later" | "earlier">("later");

watch(focusedDate, (next, prev) => {
  if (!prev || next === prev) return;
  dayDir.value = next > prev ? "later" : "earlier";
});

const transitionName = computed(() =>
  effectiveReduce.value ? undefined : `review-day-${dayDir.value}`,
);

const motionStyle = {
  "--review-enter-ms": `${REVIEW_ENTER_MS}ms`,
  "--review-leave-ms": `${REVIEW_LEAVE_MS}ms`,
  "--review-travel": `${REVIEW_TRAVEL_PX}px`,
  "--review-ease": "cubic-bezier(0.16, 1, 0.3, 1)",
} as Record<string, string>;

function summaryFor(date: string): DaySummary {
  return buildDaySummary(activities.value, date);
}

function onActivityActivate(id: number) {
  void select(id);
}

const groups = ref<{ id: number; name: string; span: string }[]>([]);
const insertOpen = ref(false);
const inserting = ref(false);

async function loadGroups() {
  const rows = await listLiveGroups();
  const next: { id: number; name: string; span: string }[] = [];
  for (const g of rows) {
    const members = await listLiveMembers(g.id);
    if (members.length === 0) continue;
    next.push({
      id: g.id,
      name: g.name,
      span: formatRelStamp(groupSpanMinutes(members)),
    });
  }
  groups.value = next;
}

async function onInsert(id: number) {
  if (inserting.value) return;
  inserting.value = true;
  insertOpen.value = false;
  try {
    const activityId = await insertGroupOnHome(id);
    await refresh();
    const ao = activities.value.find((a) => a.id === activityId);
    if (ao) {
      const parts = utcIsoToLocalParts(ao.start_at);
      animateJumpToDate(parts.date, parts.minutes);
      await select(activityId);
    }
  } finally {
    inserting.value = false;
  }
}

onMounted(() => {
  void loadGroups();
});
</script>

<template>
  <section class="review" :style="motionStyle">
    <Transition :name="transitionName">
      <div :key="focusedDate" class="review-day">
        <header class="review-header">
          <div class="review-title">
            <h1>Review</h1>
            <div class="insert-wrap" data-insert-plan>
              <button
                type="button"
                class="insert-btn"
                :disabled="groups.length === 0 || inserting"
                @click="insertOpen = !insertOpen"
              >
                Insert group / plan
              </button>
              <InsertPlanOverlay
                v-if="insertOpen"
                :rows="groups"
                @pick="onInsert"
                @close="insertOpen = false"
              />
            </div>
          </div>
          <p class="subtitle">
            {{ formatWeekdayShort(focusedDate) }} · {{ focusedDate }}
          </p>
        </header>

        <p v-if="loading" class="muted">Loading…</p>

        <template v-else>
          <template
            v-for="summary in [summaryFor(focusedDate)]"
            :key="focusedDate"
          >
            <section class="card total-card">
              <h2 class="card-title">Total tracked</h2>
              <p class="total-value">
                {{ formatDuration(summary.totalMinutes) }}
              </p>
              <p class="muted">
                {{ summary.activities.length }}
                {{
                  summary.activities.length === 1 ? "activity" : "activities"
                }}
              </p>
            </section>

            <section class="card">
              <h2 class="card-title">By category</h2>
              <p
                v-if="summary.categories.length === 0"
                class="muted empty"
              >
                No activities this day.
              </p>
              <ul v-else class="breakdown">
                <li
                  v-for="cat in summary.categories"
                  :key="cat.name"
                  class="breakdown-row"
                >
                  <span class="breakdown-name">{{ cat.name }}</span>
                  <span class="breakdown-meta">
                    {{ formatDuration(cat.durationMinutes) }}
                    ·
                    {{
                      sharePercent(
                        cat.durationMinutes,
                        summary.totalMinutes,
                      )
                    }}%
                    · {{ cat.activityCount }}
                  </span>
                </li>
              </ul>
              <p
                v-if="summary.categories.length > 0"
                class="hint"
              >
                Categories are not assigned yet — everything is Uncategorized until
                Category UI lands.
              </p>
            </section>

            <section class="card">
              <h2 class="card-title">Activities</h2>
              <p
                v-if="summary.activities.length === 0"
                class="muted empty"
              >
                Nothing recorded for this day.
              </p>
              <ul v-else class="activity-list">
                <li
                  v-for="row in summary.activities"
                  :key="row.id"
                  class="activity-row"
                  role="button"
                  tabindex="0"
                  :aria-label="`Open ${row.topic}`"
                  @click="onActivityActivate(row.id)"
                  @keydown.enter.prevent="onActivityActivate(row.id)"
                  @keydown.space.prevent="onActivityActivate(row.id)"
                >
                  <span
                    class="swatch"
                    :style="{
                      background: row.colour ?? 'var(--color-border)',
                    }"
                    aria-hidden="true"
                  />
                  <div class="activity-main">
                    <span class="topic">{{ row.topic }}</span>
                    <span class="time-range">
                      {{ row.start_time }}–{{ row.end_time }}
                    </span>
                  </div>
                  <span class="dur">{{
                    formatDuration(row.durationMinutes)
                  }}</span>
                </li>
              </ul>
            </section>
          </template>
        </template>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.review {
  height: 100%;
  min-height: 0;
  overflow: hidden;
  position: relative;
  box-sizing: border-box;
}

.review-day {
  height: 100%;
  min-height: 0;
  overflow: auto;
  padding: var(--space-4);
  box-sizing: border-box;
}

.review-header {
  margin-bottom: var(--space-4);
}

.review-title {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.insert-wrap {
  position: relative;
  flex: none;
}

.insert-btn {
  font: inherit;
  font-size: 13px;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
}

.insert-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.review h1 {
  margin: 0 0 var(--space-1);
  font-size: 1.25rem;
  font-weight: 600;
}

.subtitle {
  margin: 0;
  font-size: 13px;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.card {
  margin: 0 0 var(--space-4);
  padding: var(--space-4);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
}

.card-title {
  margin: 0 0 var(--space-3);
  font-size: 13px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.total-value {
  margin: 0 0 var(--space-1);
  font-size: 1.75rem;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
}

.muted {
  margin: 0;
  font-size: 13px;
  color: var(--color-text-muted);
}

.empty {
  margin: 0;
}

.hint {
  margin: var(--space-3) 0 0;
  font-size: 12px;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.breakdown,
.activity-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.breakdown-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-2) 0;
  border-top: 1px solid var(--color-border);
  font-size: 13px;
}

.breakdown-row:first-child {
  border-top: none;
  padding-top: 0;
}

.breakdown-name {
  font-weight: 600;
}

.breakdown-meta {
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.activity-row {
  display: grid;
  grid-template-columns: 10px 1fr auto;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-2) 0;
  border-top: 1px solid var(--color-border);
  cursor: pointer;
  border-radius: var(--radius-sm);
}

.activity-row:first-child {
  border-top: none;
  padding-top: 0;
}

.activity-row:hover {
  background: var(--color-bg);
}

.activity-row:focus-visible {
  outline: 2px solid var(--color-text-muted);
  outline-offset: 2px;
}

.swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  flex-shrink: 0;
}

.activity-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.topic {
  font-weight: 600;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.time-range {
  font-size: 12px;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.dur {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
  white-space: nowrap;
}

/* Later day: exit up / enter from below */
.review-day-later-enter-active,
.review-day-earlier-enter-active {
  transition:
    opacity var(--review-enter-ms) var(--review-ease),
    transform var(--review-enter-ms) var(--review-ease);
}

.review-day-later-leave-active,
.review-day-earlier-leave-active {
  transition:
    opacity var(--review-leave-ms) var(--review-ease),
    transform var(--review-leave-ms) var(--review-ease);
  position: absolute;
  inset: 0;
  overflow: auto;
  padding: var(--space-4);
  box-sizing: border-box;
  pointer-events: none;
}

.review-day-later-enter-from {
  opacity: 0;
  transform: translateY(var(--review-travel));
}

.review-day-later-leave-to {
  opacity: 0;
  transform: translateY(calc(-1 * var(--review-travel)));
}

.review-day-earlier-enter-from {
  opacity: 0;
  transform: translateY(calc(-1 * var(--review-travel)));
}

.review-day-earlier-leave-to {
  opacity: 0;
  transform: translateY(var(--review-travel));
}

:global(html.reduce-motion) .review-day-later-enter-active,
:global(html.reduce-motion) .review-day-later-leave-active,
:global(html.reduce-motion) .review-day-earlier-enter-active,
:global(html.reduce-motion) .review-day-earlier-leave-active {
  transition: none !important;
}

:global(html.reduce-motion) .review-day-later-enter-from,
:global(html.reduce-motion) .review-day-later-leave-to,
:global(html.reduce-motion) .review-day-earlier-enter-from,
:global(html.reduce-motion) .review-day-earlier-leave-to {
  opacity: 1 !important;
  transform: none !important;
}
</style>
