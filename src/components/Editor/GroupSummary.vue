<script setup lang="ts">
import { computed, ref, watchEffect, onBeforeUnmount, onMounted } from "vue";
import type { GroupTemplateMember } from "../../lib/models/types";
import { formatDuration, bucketByTag, type DayActivityRow } from "../../lib/review/daySummary";
import { useCategories } from "../../composables/useCategories";
import type { HomeFilter } from "../../composables/useHomeReview";
import { activityRail } from "../../lib/review/activityRail";
import RailRows from "../Review/RailRows.vue";
import Icon from "../ui/Icon.vue";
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



interface Position { top: number; picked: number | null; filter: HomeFilter; expanded: boolean; folded: boolean }
const props = defineProps<{
  members: GroupTemplateMember[];
  title?: string;
  saved?: Position;
}>();

const emit = defineEmits<{
  remember: [value: Position];
  select: [id: number];
  highlight: [muted: Set<number>, hovered: number | null];
}>();

const folded = ref(props.saved?.folded ?? false);
const shelf = ref<HTMLElement>();
const tracked = computed(() => trackedMinutes(props.members));
const latest = computed(() => latestMinutes(props.members));
const { categories } = useCategories();
const expanded = ref(props.saved?.expanded ?? false);
const hovered = ref<number | null>(null);
const filter = ref<HomeFilter>(props.saved?.filter ?? null);
const picked = ref<number | null>(props.saved?.picked ?? null);
const activePick = computed(() => props.members.some(m => m.id === picked.value) ? picked.value : null);
function remember(): Position {
  return { top: shelf.value?.scrollTop ?? 0, picked: picked.value, filter: filter.value, expanded: expanded.value, folded: folded.value };
}

onMounted(() => {
  if (shelf.value && props.saved) shelf.value.scrollTop = props.saved.top;
});
onBeforeUnmount(() => emit("remember", remember()));
async function select(id: number | null) {
  if (id == null) return;
  if (props.title != null) picked.value = picked.value === id ? null : id;
  else { picked.value = id; emit("select", id); }
}
const context = { filter, hovered, select };
const byId = computed(() => new Map(props.members.map(m => [m.id, m])));
function muted(id: number) {
  const tags = byId.value.get(id)?.category_ids ?? [];
  const key = filter.value;
  return key === "uncategorized" ? !!tags.length : typeof key === "number" && !tags.includes(key);
}
watchEffect(() => {
  if (props.title == null) emit("highlight", new Set(props.members.filter(m => muted(m.id)).map(m => m.id)), hovered.value ?? activePick.value);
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
  <section ref="shelf" class="summary panel-scroll" :class="{ folded }">
    <header class="card summary-header">
      <button type="button" class="fold" :aria-expanded="!folded" @click="folded = !folded">
        <span>{{ title ?? "Summary" }}</span><Icon name="chevron" />
      </button>
      <div class="picture"><div>
        <GroupMiniature v-if="members.length" :members="members" :end="latest" :highlight="hovered ?? activePick" :muted="muted" />
        <p v-else class="muted guide">Draw on the canvas or add a Template to begin.</p>
      </div></div>
      <dl class="dur-grid">
        <div><dt>Duration</dt><dd>{{ formatDuration(latest) }}</dd></div>
        <div><dt>Active time</dt><dd>{{ formatDuration(tracked) }}</dd></div>
        <div><dt>Empty time</dt><dd>{{ formatDuration(latest - tracked) }}</dd></div>
      </dl>
    </header>

    <CategoryBreakdown v-if="members.length" v-model:expanded="expanded" :context="context" :day="summary" />

    <section v-grid-block class="card">
      <h2 class="card-title">Activities · {{ members.length }}</h2>
      <p v-if="blocks.length === 0" class="muted">No activities yet.</p>
      <div v-else class="activity-blocks">
        <div v-for="block in blocks" :key="block.day" class="day-block">
          <h3 class="day-head">Day {{ block.day }}</h3>
          <RailRows :rail="block.rail" :hovered="hovered ?? activePick" :muted="muted"
            :time="id => formatMemberRange(byId.get(id)!)" :duration="id => formatDuration(byId.get(id)!.duration_min)"
            @hover="hovered = $event" @pick="select" />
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
  container-type: inline-size;
}
.summary .card { width: 100%; }
.summary .guide { padding: var(--u-4) var(--pad); line-height: var(--lh-prose); text-align: center; }
.summary { scroll-padding-top: min(420px, 58vh); }
.folded { scroll-padding-top: 120px; }
.summary :deep(.activity-row:focus-visible) { outline-offset: -2px; }
.summary-header { position: sticky; top: 0; z-index: 2; }
.fold {
  display: flex; align-items: center; justify-content: space-between; gap: var(--gap);
  width: 100%; padding: 0; font-size: var(--size-section); font-weight: 700;
  text-align: left; background: transparent; color: inherit; cursor: pointer;
}
.fold span { min-width: 0; text-overflow: ellipsis; overflow: hidden; white-space: nowrap; }
.fold :deep(svg) { flex: none; transform: rotate(180deg); }
.folded .fold :deep(svg) { transform: none; }
.picture { display: grid; grid-template-rows: 1fr; transition: grid-template-rows 240ms ease; }
[data-still] .picture { transition: none; }
.folded .picture { grid-template-rows: 0fr; }
.picture > div { overflow: hidden; display: grid; place-items: center; }
.dur-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: var(--gap);
  text-align: center;
  margin: var(--pad) 0 0;
}

.dur-grid dt {
  margin: 0;
  font-size: var(--size-body);
  color: var(--color-text-muted);
}

.dur-grid dd {
  margin: 0;
  font-size: var(--size-summary);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: -0.02em;
  line-height: var(--lh-title);
}

@container (max-width: 340px) {
  .dur-grid dt { font-size: var(--size-label); }
  .dur-grid { gap: 2px; }
}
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

</style>
