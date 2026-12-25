<script setup lang="ts">
import { computed, ref } from "vue";
import { useActivities } from "../../composables/useActivities";
import { nameIndex, namePreviews, type NameMode } from "../../lib/review/homeFilter";
import { defaultCalendar, type TrackingOption, type TrackingSettings } from "../../lib/review/trackingCalendar";
import { MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import Icon from "../ui/Icon.vue";
import ListPicker from "../ui/ListPicker.vue";
import SegmentControl from "../ui/SegmentControl.vue";

const props = defineProps<{ initial?: TrackingSettings; tags: TrackingOption[] }>();
const emit = defineEmits<{ save: [settings: TrackingSettings]; cancel: [] }>();
const { activities } = useActivities();
const filters = [
  { value: "all", label: "All" }, { value: "category", label: "Tag" },
  { value: "topic", label: "Name" }, { value: "uncategorized", label: "Untagged" },
];
const measures = [{ value: "duration", label: "Duration" }, { value: "count", label: "Activity count" }];

// Keep each draft while switching methods. Only the selected rule goes into the tab.
const initial = props.initial ?? defaultCalendar();
const method = ref(initial.key.split(":")[0]);
const tagKey = ref(initial.key);
const tag = computed(() => props.tags.find(t => t.key === tagKey.value));
const query = ref(initial.key.startsWith("topic:") ? initial.key.slice(6) : "");
const mode = ref(initial.mode);
const expanded = ref<NameMode | null>(null);
const names = computed(() => nameIndex(activities.value));
const previews = computed(() => namePreviews(names.value, query.value.trim()));
const measure = ref(initial.measure);
const hours = ref(Math.floor(initial.goal / 60));
const minutes = ref(initial.goal % 60);
const count = ref(initial.countGoal);
const goal = computed(() => hours.value * 60 + minutes.value);
const validDuration = computed(() => Number.isInteger(hours.value) && hours.value >= 0
  && Number.isInteger(minutes.value) && minutes.value >= 0 && minutes.value < 60
  && goal.value > 0 && goal.value <= MINUTES_PER_DAY);
const validCount = computed(() => Number.isSafeInteger(count.value) && count.value >= 1);
const validGoal = computed(() => measure.value === "duration" ? validDuration.value : validCount.value);
const validFilter = computed(() => {
  if (method.value === "category") return !!tag.value;
  if (method.value === "topic") return !!query.value.trim();
  return true;
});

function submit() {
  if (!validFilter.value || !validGoal.value) return;
  let key = method.value;
  if (key === "category") key = tagKey.value;
  if (key === "topic") key = "topic:" + query.value.trim();
  emit("save", {
    key, mode: mode.value, measure: measure.value,
    goal: validDuration.value ? goal.value : initial.goal,
    countGoal: validCount.value ? count.value : initial.countGoal,
  });
}

function collapsePreview(event: KeyboardEvent) {
  if (method.value !== "topic" || expanded.value === null) return;
  event.stopPropagation();
  expanded.value = null;
}
</script>

<template>
  <form class="calendar-editor" @submit.prevent="submit" @keydown.esc="collapsePreview">
    <strong>{{ !props.initial ? "New calendar" : "Edit calendar" }}</strong>
    <span class="caption">Filter by</span>
    <SegmentControl v-model="method" class="methods" label="Filter by" :options="filters" />
    <template v-if="method === 'category'">
      <ListPicker label="Tag" :options="tags" :disabled="!tags.length" :prompt="tag?.label ?? 'Choose a tag'" @pick="tagKey = $event" />
      <span v-if="!tags.length">No tags yet.</span>
    </template>
    <template v-else-if="method === 'topic'">
      <label>Activity name
        <input v-model="query" type="text" placeholder="Enter an activity name" @input="expanded = null" />
      </label>
      <span v-if="!query.trim()" class="muted">Enter an activity name.</span>
      <template v-else>
        <span v-if="!previews[0].entries.length" class="muted">No matching activities yet.</span>
        <div v-for="preview in previews" :key="preview.value" class="match">
          <label class="option">
            <input v-model="mode" type="radio" name="mode" :value="preview.value" />
            <strong>{{ preview.label }}</strong>
            <span class="muted">{{ preview.entries.length }} {{ preview.entries.length === 1 ? "name" : "names" }}</span>
          </label>
          <ul v-if="preview.entries.length" :class="{ full: expanded === preview.value }">
            <li v-for="item in expanded === preview.value ? preview.entries : preview.examples" :key="item.label">
              <span :title="item.label">{{ item.label }}</span><span>{{ item.count }}</span>
            </li>
          </ul>
          <button
            v-if="preview.entries.length > 3" type="button" class="more"
            :aria-expanded="expanded === preview.value"
            @click="expanded = expanded === preview.value ? null : preview.value"
          >{{ expanded === preview.value ? "Show less" : "Show " + (preview.entries.length - 3) + " more" }}</button>
        </div>
      </template>
    </template>
    <span class="caption">Measure by</span>
    <SegmentControl v-model="measure" label="Measure by" :options="measures" />
    <span class="caption">Daily goal</span>
    <div v-if="measure === 'duration'" class="row duration">
      <label><input v-model.number="hours" type="number" required min="0" max="24" />hours</label>
      <label><input v-model.number="minutes" type="number" required min="0" max="59" />min</label>
    </div>
    <div v-else class="row count">
      <button class="icon-btn" type="button" aria-label="Decrease goal" :disabled="!validCount || count <= 1" @click="count--"><Icon name="minus" /></button>
      <input v-model.number="count" type="number" required min="1" aria-label="Daily activity goal" />
      <button class="icon-btn" type="button" aria-label="Increase goal" :disabled="count >= Number.MAX_SAFE_INTEGER" @click="count = validCount ? count + 1 : 1"><Icon name="plus" /></button>
      activities
    </div>
    <span v-if="!validGoal">{{ measure === "duration" ? "Choose 1 minute to 24 hours." : "Enter a whole number of at least 1." }}</span>
    <div class="row actions">
      <button type="button" class="btn" @click="emit('cancel')">Cancel</button>
      <button type="submit" class="btn primary" :disabled="!validGoal || !validFilter">{{ props.initial ? "Save" : "Add calendar" }}</button>
    </div>
  </form>
</template>

<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped>
.calendar-editor, .match, label {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--u-1);
}
.caption, .calendar-editor > label, .muted, .duration label, .count {
  color: var(--color-text-muted);
  font-size: var(--size-label);
}
.caption { margin-top: var(--u-1); }
.methods :deep(.segment-btn) { padding: 0; }
@container (max-width: 288px) {
  .methods :deep(.segment-btn) { font-size: var(--size-label); }
}
input:not([type=radio]), .more {
  font-size: var(--size-body);
  color: var(--color-text);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
input:not([type=radio]) {
  padding: 0 var(--u-1);
  min-width: 0;
  width: 100%;
  height: var(--u-4);
  background: var(--color-bg);
  font-variant-numeric: tabular-nums;
}
.row, .option, .duration label {
  display: flex;
  gap: var(--u-1);
  align-items: center;
}
.duration label { flex: 1; min-width: 0; }
.count .icon-btn { flex: none; width: var(--u-4); height: var(--u-4); }
.count input { text-align: center; }
.count input::-webkit-inner-spin-button { appearance: none; }
.actions { margin-top: var(--u-1); justify-content: space-between; }
.actions button { height: var(--u-4); }
button:disabled { cursor: default; opacity: .45; }
.option { cursor: pointer; min-height: var(--u-3); }
.option input { accent-color: var(--color-text); margin: 0; width: var(--u-2); height: var(--u-2); }
.option .muted { margin-left: auto; }
.match { gap: 0; }
ul { margin: 0; padding: 0 0 0 var(--u-3); color: var(--color-text-muted); }
.full { max-height: calc(16 * var(--unit)); overflow-y: auto; scrollbar-width: thin; }
li { display: flex; gap: var(--u-1); font-size: var(--size-label); line-height: var(--lh-label); }
li span:first-child { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.more {
  cursor: pointer;
  margin-left: var(--u-3);
  justify-self: start;
  height: var(--u-3);
  background: transparent;
  padding: 0;
}
.more:hover { text-decoration: underline; }
</style>
