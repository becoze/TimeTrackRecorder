<script setup lang="ts">
import { computed, ref, watchEffect } from "vue";
import type { GroupTemplateMember } from "../../lib/models/types";
import { formatDuration, bucketByTag, type DayActivityRow } from "../../lib/review/daySummary";
import { useCategories } from "../../composables/useCategories";
import type { HomeFilter } from "../../composables/useHomeReview";
import { activityRail } from "../../lib/review/activityRail";
import ActivityRail from "../Review/ActivityRail.vue";
import CategoryBreakdown from "../Review/CategoryBreakdown.vue";
import GroupMiniature from "../Library/GroupMiniature.vue";
import { vGridBlock } from "../../composables/gridPlacement";
import {
  activityBlocks,
  formatMemberRange,
  latestMinutes,
  memberSpan,
  memberKind,
  trackedMinutes,
} from "../../lib/timeline/group";

import EmptyState from "../ui/EmptyState.vue";

const props = defineProps<{
  members: GroupTemplateMember[];
  title?: string;
}>();

const emit = defineEmits<{
  select: [id: number];
  highlight: [muted: Set<number>, hovered: number | null];
}>();

const tracked = computed(() => trackedMinutes(props.members));
const latest = computed(() => latestMinutes(props.members));
const { categories } = useCategories();
const expanded = ref(false);
const hovered = ref<number | null>(null);
const filter = ref<HomeFilter>(null);
const picked = ref<number | null>(null);
async function select(id: number | null) {
  if (id == null) return;
  if (props.title) picked.value = picked.value === id ? null : id;
  else emit("select", id);
}
const context = { filter, hovered, select };
const byId = computed(() => new Map(props.members.map(m => [m.id, m])));
function muted(id: number) {
  const tags = byId.value.get(id)?.category_ids ?? [];
  const key = filter.value;
  return key === "uncategorized" ? !!tags.length : typeof key === "number" && !tags.includes(key);
}
watchEffect(() => {
  if (!props.title) emit("highlight", new Set(props.members.filter(m => muted(m.id)).map(m => m.id)), hovered.value);
});
function row(m: GroupTemplateMember): DayActivityRow {
  const [start_time, end_time = ""] = formatMemberRange(m).split(" – ");
  return { id: m.id, topic: m.topic, colour: m.colour, kind: memberKind(m),
    durationMinutes: m.duration_min, start_time, end_time };
}
const summary = computed(() => {
  const activities = props.members.map(row);
  return { date: "", totalMinutes: tracked.value, activities,
    ...bucketByTag(props.members, props.members.map(memberSpan), activities, categories.value) };
});
const blocks = computed(() => activityBlocks(props.members).map(block => ({
  day: block.day,
  rail: activityRail({ ...summary.value, activities: block.members.map(row) }, byId.value, new Date(), [], 0),
})));
</script>

<template>
  <section class="summary">
    <header v-grid-block class="summary-header">
      <h1>{{ title ?? "Summary" }}</h1>
      <GroupMiniature v-if="title && members.length" :members="members" :end="latest" :highlight="hovered ?? picked" :muted="muted" />
    </header>

    <section v-grid-block class="card total-card">
      <dl class="dur-grid">
        <div><dt>Duration</dt><dd>{{ formatDuration(latest) }}</dd></div>
        <div><dt>Active time</dt><dd>{{ formatDuration(tracked) }}</dd></div>
        <div><dt>Empty time</dt><dd>{{ formatDuration(latest - tracked) }}</dd></div>
      </dl>
      <p class="muted">
        {{ members.length }}
        {{ members.length === 1 ? "activity" : "activities" }}
      </p>
    </section>

    <CategoryBreakdown v-if="members.length" v-model:expanded="expanded" :context="context" :day="summary" />

    <section v-grid-block class="card">
      <h2 class="card-title">Activities</h2>
      <EmptyState v-if="blocks.length === 0">Nothing recorded.</EmptyState>
      <div v-else class="activity-blocks">
        <div v-for="block in blocks" :key="block.day" class="day-block">
          <h3 class="day-head">Day {{ block.day }}</h3>
          <ActivityRail :rail="block.rail" :hovered="hovered ?? picked" :muted="muted">
            <ul class="activity-list">
              <li v-for="part in block.rail.routes" :key="part.id" :style="{ marginTop: part.before + 'px' }">
                <button class="activity-row" :class="{ dim: muted(part.id), linked: (hovered ?? picked) === part.id }"
                  @pointerenter="hovered = part.id" @pointerleave="hovered = null" @click="select(part.id)">
                  <span class="activity-main">
                    <span class="topic">{{ part.row.topic }}</span>
                    <span class="time-range">{{ formatMemberRange(byId.get(part.id)!) }}</span>
                  </span>
                  <span class="dur">{{ formatDuration(part.row.durationMinutes) }}</span>
                </button>
              </li>
            </ul>
          </ActivityRail>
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
  grid-template-columns: repeat(3, 1fr);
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

.activity-list .activity-row {
  width: 100%;
  text-align: left;
  grid-template-columns: 1fr auto;
  padding: var(--u-1) 0;
  background: transparent;
  color: inherit;
}
.activity-row:hover { background: var(--color-bg); }
.dim { opacity: 0.32; }
.linked { background: var(--color-bg); }
h1 { overflow-wrap: anywhere; }

.activity-blocks {
  display: flex;
  flex-direction: column;
  gap: var(--u-2);
}

.category-card { margin-bottom: var(--gap); }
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
  padding: 0 0 0 var(--rail);
}

</style>
