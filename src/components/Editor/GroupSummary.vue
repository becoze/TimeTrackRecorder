<script setup lang="ts">
import { computed } from "vue";
import type { GroupTemplateMember } from "../../lib/models/types";
import { formatDuration } from "../../lib/review/daySummary";
import { formatRelStamp } from "../../lib/timeline/relAxis";
import {
  activityBlocks,
  formatMemberRange,
  latestMinutes,
  trackedMinutes,
} from "../../lib/timeline/groupSummary";

const props = defineProps<{
  members: GroupTemplateMember[];
}>();

const emit = defineEmits<{
  select: [id: number];
}>();

const tracked = computed(() => trackedMinutes(props.members));
const latest = computed(() => latestMinutes(props.members));
const blocks = computed(() => activityBlocks(props.members));

function onActivate(id: number) {
  emit("select", id);
}
</script>

<template>
  <section class="summary">
    <header class="summary-header">
      <h1>Summary</h1>
    </header>

    <section class="card total-card">
      <h2 class="card-title">Duration</h2>
      <dl class="dur-grid">
        <div>
          <dt>Tracked</dt>
          <dd>{{ formatDuration(tracked) }}</dd>
        </div>
        <div>
          <dt>Latest</dt>
          <dd>{{ formatRelStamp(latest) }}</dd>
        </div>
      </dl>
      <p class="muted">
        {{ members.length }}
        {{ members.length === 1 ? "activity" : "activities" }}
      </p>
    </section>

    <section class="card">
      <h2 class="card-title">By category</h2>
      <p class="hint">Not built yet.</p>
    </section>

    <section class="card">
      <h2 class="card-title">Activities</h2>
      <p v-if="blocks.length === 0" class="muted empty">
        Nothing recorded.
      </p>
      <div v-else class="activity-blocks">
        <div v-for="block in blocks" :key="block.day" class="day-block">
          <h3 class="day-head">Day {{ block.day }}</h3>
          <ul class="activity-list">
            <li
              v-for="row in block.members"
              :key="row.id"
              class="activity-row"
              role="button"
              tabindex="0"
              :aria-label="`Select ${row.topic}`"
              @click="onActivate(row.id)"
              @keydown.enter.prevent="onActivate(row.id)"
              @keydown.space.prevent="onActivate(row.id)"
            >
              <span
                class="swatch"
                :style="{ background: row.colour || 'var(--color-border)' }"
                aria-hidden="true"
              />
              <div class="activity-main">
                <span class="topic">{{ row.topic }}</span>
                <span class="time-range">{{ formatMemberRange(row) }}</span>
              </div>
              <span class="dur">{{ formatDuration(row.duration_min) }}</span>
            </li>
          </ul>
        </div>
      </div>
    </section>
  </section>
</template>

<style scoped>
.summary {
  height: 100%;
  min-height: 0;
  overflow: auto;
  padding: var(--space-4);
  box-sizing: border-box;
}

.summary-header {
  margin-bottom: var(--space-4);
}

.summary h1 {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 600;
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

.dur-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3);
  margin: 0 0 var(--space-2);
}

.dur-grid dt {
  margin: 0 0 4px;
  font-size: 12px;
  color: var(--color-text-muted);
}

.dur-grid dd {
  margin: 0;
  font-size: 1.5rem;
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
  margin: 0;
  font-size: 12px;
  color: var(--color-text-muted);
  line-height: 1.45;
}

.activity-blocks {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.day-head {
  margin: 0 0 var(--space-2);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--color-text);
}

.activity-list {
  list-style: none;
  margin: 0;
  padding: 0;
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
</style>
