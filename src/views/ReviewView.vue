<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useActivities } from "../composables/useActivities";
import { useCategories } from "../composables/useCategories";
import { useReduceMotion } from "../composables/useReduceMotion";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { usePlans } from "../composables/usePlans";
import { useGroupTemplates } from "../composables/useGroupTemplates";
import { vGridBlock } from "../composables/gridPlacement";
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

const { activities, loading, select } = useActivities();
const { insertGroup } = usePlans();
const { categories, load: loadCategories } = useCategories();
const { focusedDate, animateJumpToDate } = useTimelineViewport();
const { effectiveReduce } = useReduceMotion();

onMounted(() => {
  void loadCategories();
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
  return buildDaySummary(activities.value, date, categories.value);
}

function onActivityActivate(id: number) {
  void select(id);
}

const groups = ref<{ id: number; name: string; span: string }[]>([]);
const insertOpen = ref(false);
const inserting = ref(false);

async function loadGroups() {
  groups.value = await useGroupTemplates().insertable();
}

async function onInsert(id: number) {
  if (inserting.value) return;
  inserting.value = true;
  insertOpen.value = false;
  try {
    const ao = await insertGroup(id);
    const parts = utcIsoToLocalParts(ao.start_at);
    animateJumpToDate(parts.date, parts.minutes);
    await select(ao.id);
  } catch (e) {
    // Nothing was selected, so there is no editor to show it in (as for a failed create).
    console.error("Insert group failed", e);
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
        <header v-grid-block class="review-header">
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
            <section v-grid-block class="card total-card">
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

            <section v-grid-block class="card">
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
                  :key="cat.id ?? 'uncategorized'"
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
            </section>

            <section v-grid-block class="card">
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

<style scoped src="../styles/shared/card.css"></style>
<style scoped src="../styles/shared/summary.css"></style>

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
  padding: var(--pad);
  box-sizing: border-box;
}

.review-header {
  margin-bottom: var(--gap);
}

.review-title {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--u-2);
}

.insert-wrap {
  position: relative;
  flex: none;
}

.insert-btn {
  font: inherit;
  font-size: var(--size-body);
  height: var(--control-h);
  padding: 0 var(--u-1);
  border-radius: var(--radius-control);
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
  corner-shape: var(--corner-shape);
}

.insert-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.review h1 {
  margin: 0;
  font-size: var(--size-page);
  font-weight: 700;
  line-height: var(--lh-page);
}

.subtitle {
  margin: 0;
  font-size: var(--size-body);
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}

.total-value {
  margin: 0;
  font-size: var(--size-page);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  line-height: var(--lh-page);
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
  gap: var(--u-2);
  padding: var(--u-1) 0;
  border-top: 1px solid var(--color-border);
  font-size: var(--size-body);
}

.breakdown-row:first-child {
  border-top: none;
  padding-top: 0;
}

.breakdown-name {
  font-weight: 700;
}

.breakdown-meta {
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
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
  padding: var(--pad);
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
</style>
