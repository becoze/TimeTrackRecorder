<script setup lang="ts">
import { computed } from "vue";
import type { GroupTemplateMember } from "../../lib/models/types";
import { formatDuration } from "../../lib/review/daySummary";
import { formatRelStamp } from "../../lib/timeline/relAxis";
import { vGridBlock } from "../../composables/gridPlacement";
import {
  activityBlocks,
  formatMemberRange,
  latestMinutes,
  trackedMinutes,
} from "../../lib/timeline/group";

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
    <header v-grid-block class="summary-header">
      <h1>Summary</h1>
    </header>

    <section v-grid-block class="card total-card">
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

    <section v-grid-block class="card">
      <h2 class="card-title">By category</h2>
      <p class="hint">Not built yet.</p>
    </section>

    <section v-grid-block class="card">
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

<style scoped src="../../styles/shared/card.css"></style>
<style scoped src="../../styles/shared/summary.css"></style>

<style scoped>
.summary {
  height: 100%;
  min-height: 0;
  overflow: auto;
  padding: var(--pad);
  box-sizing: border-box;
}

.summary-header {
  margin-bottom: var(--gap);
}

.summary h1 {
  margin: 0;
  font-size: var(--size-page);
  font-weight: 700;
  line-height: var(--lh-page);
}

.dur-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--u-2);
  margin: 0 0 var(--u-1);
}

.dur-grid dt {
  margin: 0;
  font-size: var(--size-body);
  color: var(--color-text-muted);
}

.dur-grid dd {
  margin: 0;
  font-size: var(--size-title);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  line-height: var(--lh-title);
}

.hint {
  margin: 0;
  font-size: var(--size-body);
  color: var(--color-text-muted);
  line-height: var(--lh-body);
}

.activity-blocks {
  display: flex;
  flex-direction: column;
  gap: var(--u-2);
}

.day-head {
  margin: 0 0 var(--u-1);
  font-size: var(--size-body);
  font-weight: 700;
  letter-spacing: 0.04em;
  color: var(--color-text);
}

.activity-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

</style>
