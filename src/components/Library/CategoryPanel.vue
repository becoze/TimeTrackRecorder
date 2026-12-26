<script setup lang="ts">
import UsageFilterPanel from "../filter/UsageFilterPanel.vue";
import { vGridAnchor, vGridBlock } from "../../composables/gridPlacement";
import Chevron from "../ui/Chevron.vue";
import Icon from "../ui/Icon.vue";
import DeleteButton from "../ui/DeleteButton.vue";
import { computed, nextTick, onUnmounted, ref, watch } from "vue";
import AoMark from "../ui/AoMark.vue";
import { useOnColour } from "../../composables/useOnColour";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { tagHeaderFrames, tagHeaderTiming } from "../../lib/motion/tagHeader";
import { buildDaySummary } from "../../lib/review/daySummary";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import { utcIsoToLocalParts } from "../../lib/timeline/aoInterval";
import { isUsageFilterApplied, type UsageFilterState } from "../../lib/filter/usageFilter";
import type { ActivityObject } from "../../lib/models/types";
import type { Category } from "../../lib/models/types";

const props = defineProps<{
  category: Category;
  filters: Record<number, UsageFilterState>;
  /** Colour reset set for the open filter. The panel does not build it. */
  defaultColours: string[];
  usageOpen: Record<number, boolean>;
  filterOpen: number | null;
  colourPickFor: number | null;
  filteredUsage: (id: number) => ActivityObject[];
  usageRow: (ao: ActivityObject) => {
    duration: string;
    time: string;
    date: string;
  };
  /** What deleting it reaches past itself, for the delete bubble; null: no bubble (T57 Q4). */
  deleteReach: string | null;
}>();

const emit = defineEmits<{
  togglePanel: [cat: Category];
  updateName: [id: number, name: string];
  updateColour: [id: number, hex: string];
  toggleUsage: [id: number];
  toggleFilter: [id: number];
  filterApply: [id: number];
  updateFilter: [id: number, f: UsageFilterState];
  usageRow: [id: number, e: MouseEvent];
  makeTemplate: [];
  delete: [id: number];
  toggleColourPick: [id: number];
}>();

const id = () => props.category.id;

/** The funnel turns Red while the filter narrows the list (T26 Q8). */
function filterApplied(): boolean {
  const f = props.filters[id()];
  return !!f && isUsageFilterApplied(f, props.defaultColours);
}
const filterButton = ref<HTMLButtonElement>();
const activeFilter = ref<InstanceType<typeof UsageFilterPanel>>();

function toggleFilter() {
  if (activeFilter.value) activeFilter.value.apply("pointer");
  else emit("toggleFilter", id());
}

function closeFilter(by: "pointer" | "key") {
  emit("filterApply", id());
  if (by === "key") filterButton.value?.focus();
}

const on = useOnColour(() => props.category.colour);
const { effectiveReduce } = useReduceMotion();
const tag = ref<HTMLLabelElement>();
const actions = ref<HTMLElement>();
const details = ref<HTMLElement>();
const expanded = computed(() => !!props.usageOpen[id()]);
const motions: Animation[] = [];

function stopMotion() {
  for (const motion of motions) motion.cancel();
  motions.length = 0;
}

// Read the current pose before cancelling so a second click can reverse in flight.
watch([expanded, id, effectiveReduce], async ([open, key, still], [wasOpen, previous]) => {
  const input = tag.value?.control;
  if (still || key !== previous || open === wasOpen || !tag.value || !input || !actions.value || !details.value) {
    stopMotion();
    return;
  }
  const parts = [tag.value, actions.value, details.value];
  const before = parts.map(el => el.getBoundingClientRect());
  const height = input.getBoundingClientRect().height;
  stopMotion();
  await nextTick();
  if (!tag.value || open !== expanded.value || key !== id() || effectiveReduce.value) return;
  const after = parts.map(el => el.getBoundingClientRect());
  const textScale = height / input.getBoundingClientRect().height;
  const timing = tagHeaderTiming(open);
  parts.forEach((el, i) => {
    const { transform, text } = tagHeaderFrames(before[i], after[i], open, i === 0 ? textScale : undefined);
    motions.push(el.animate({ transform }, timing));
    if (text.length) motions.push(input.animate({ transform: text }, timing));
  });
});
onUnmounted(stopMotion);

const rows = computed(() => props.filteredUsage(id()));
const history = computed(() => {
  const byDay = new Map<string, ActivityObject[]>();
  for (const a of rows.value) {
    const { date } = utcIsoToLocalParts(a.start_at);
    const list = byDay.get(date) ?? [];
    list.push(a);
    byDay.set(date, list);
  }
  const now = new Date();
  return [...byDay].sort(([a], [b]) => b.localeCompare(a)).map(([date, items]) => {
    // Keep Home's order and marks, but use the full time range even for an overnight AO.
    const labels = new Map(items.map(a => [a.id, props.usageRow(a)]));
    const activities = buildDaySummary(items, date, [], now).activities.map(a => ({
      ...a, ...labels.get(a.id)!, topic: a.topic || "Untitled",
    }));
    return { date: labels.get(items[0].id)!.date, activities };
  });
});
</script>

<template>
  <div v-grid-block.content class="panel" :class="{ expanded }">
    <div class="chrome">
      <button
        type="button"
        class="btn icon" title="Close"
        aria-label="Close"
        @click="emit('togglePanel', category)"
      >
        <Icon name="close" />
      </button>
      <DeleteButton look="bare" align="end" label="Delete tag" within=".panel" @confirm="emit('delete', id())">
        <template v-if="deleteReach" #bubble>
          <p class="reach">{{ deleteReach }}</p>
        </template>
      </DeleteButton>
    </div>
    <div class="hero">
      <div class="name-row"><label ref="tag" class="tag-name on-colour" data-name-row :data-on="on" :style="{ background: category.colour || 'var(--color-bg)' }">
        <input aria-label="Tag name" :value="category.name"
          @keydown.enter="($event.target as HTMLInputElement).blur()"
          @change="emit('updateName', id(), ($event.target as HTMLInputElement).value)" />
      </label></div>
      <div ref="actions" class="tag-actions">
        <div class="inline colour" data-colour-pick>
          <button
            type="button"
            class="btn"
            aria-label="Change colour"
            @click="emit('toggleColourPick', id())"
          ><Icon name="palette" />Colour</button>
          <div v-if="colourPickFor === id()" v-grid-anchor="{ align: 'start' }" class="swatches surface-float">
            <button
              v-for="hex in COLOUR_CYCLE"
              :key="hex"
              type="button"
              class="swatch" :aria-label="hex"
              :style="{ background: hex }"
              @click="emit('updateColour', id(), hex)"
            />
          </div>
        </div>
        <button class="btn emphasis" type="button" @click="emit('makeTemplate')"><Icon name="plus" />Create Template</button>
      </div>
    </div>
    <div ref="details">
      <div class="used-row">
        <button type="button" class="btn used" :aria-expanded="expanded" @click="emit('toggleUsage', id())">
          Activities · {{ rows.length }}
          <span class="fold">
            <Chevron :dir="expanded ? 'up' : 'down'" />
          </span>
        </button>
        <button
          v-if="expanded"
          type="button"
          class="btn icon filt"
          :class="{ on: filterApplied() }"
          ref="filterButton"
          :aria-expanded="filterOpen === id()"
          data-filter-toggle
          title="Filter"
          aria-label="Filter"
          @click="toggleFilter"
        >
          <Icon name="filter" />
        </button>
        <div
          v-if="expanded && filterOpen === id() && filters[id()]"
          v-grid-anchor="{ align: 'end', beside: filterButton }"
          class="filter-pop"
        >
          <UsageFilterPanel
            ref="activeFilter"
            :model-value="filters[id()]"
            :default-colours="defaultColours"
            @update:model-value="emit('updateFilter', id(), $event)"
            @apply="closeFilter"
          />
        </div>
      </div>
      <Transition name="results" :css="!effectiveReduce">
        <div v-if="expanded" class="usage">
          <p v-if="!rows.length">No matching activities.</p>
          <section v-for="block in history" :key="block.date">
            <h3>{{ block.date }}</h3>
            <ul class="activity-list">
              <li v-for="row in block.activities" :key="row.id">
                <button type="button" class="activity-row"
                  :aria-label="[block.date, row.kind, row.topic, row.time, row.duration].join(', ')"
                  @click="emit('usageRow', row.id, $event)">
                  <AoMark :kind="row.kind" :colour="row.colour" />
                  <span class="topic" :title="row.topic">{{ row.topic }}</span>
                  <span class="time-range">{{ row.time }}</span>
                  <span class="dur">{{ row.duration }}</span>
                </button>
              </li>
            </ul>
          </section>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style scoped src="../../styles/shared/actions.css"></style>
<style scoped src="../../styles/shared/panel.css"></style>
<style scoped src="../../styles/shared/summary.css"></style>

<style scoped>
/* The delete bubble's warning (T57 Q4). */
.reach {
  margin: 0;
}
.used-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}
.panel { max-width: 696px; margin: 0 auto; }
.chrome { --control-h: var(--action-h); justify-content: space-between; margin: 0; }
.hero, .tag-actions { display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: var(--pad); }
/* On narrow windows the tree sits above the panel. Leave room for Activities. */
.hero { min-height: min(48vh, 60cqh); align-content: center; padding-block: var(--gap); }
.expanded .hero { min-height: 96px; }
.expanded .name-row { flex-basis: auto; }
.expanded .tag-name { padding: var(--gap) var(--pad); }
.expanded .tag-name input { font-size: var(--size-title); }
.name-row { flex-basis: 100%; display: flex; justify-content: center; min-width: 0; }
.tag-name { padding: var(--pad); border-radius: var(--radius-block); corner-shape: var(--corner-shape); max-width: 100%; }
.tag-name input { text-align: center; color: var(--on); font: inherit; font-size: var(--size-page); font-weight: 700; field-sizing: content; min-width: 8ch; max-width: min(32ch, 42vw); background: transparent; }
.filt { position: absolute; right: 0; }
.results-enter-active { transition: opacity 180ms ease 60ms; }
.results-leave-active { transition: opacity 120ms ease; pointer-events: none; }
.results-enter-from, .results-leave-to { opacity: 0; }
[data-still] .fold :deep(.chev-icon) { transition: none; }
/* Red marks the state: the list is filtered (blueprint §8; T26 Q8). */
.filt.on {
  color: var(--color-mark);
}
.fold {
  display: inline-flex;
  font-size: var(--size-label);
  color: var(--color-text);
}
.filter-pop {
  position: absolute;
  z-index: 8;
  width: min(320px, 100cqw);
  height: min(624px, round(down, 100cqh - var(--gap), var(--grid)));
  padding-right: var(--gap);
  container-type: size;
}
.usage { container-type: inline-size; font-variant-numeric: tabular-nums; }
.usage section { display: grid; grid-template-columns: 104px minmax(0, 1fr); }
.usage h3 { margin: var(--pad) 0 0; font: inherit; color: var(--color-text-muted); }
.activity-list { margin: 0; padding: 0; list-style: none; }
.usage .activity-row {
  grid-template-columns: var(--u-3) minmax(0, 1fr) 112px 96px;
  width: 100%;
  min-height: 48px;
  padding: var(--gap) 0;
  row-gap: 0;
  text-align: left;
  color: inherit;
  background: transparent;
}
.usage .activity-row:is(:hover, :focus-visible) {
  --color-surface: var(--color-bg);
  background: var(--color-bg);
}
.activity-row:focus-visible .topic { white-space: normal; overflow-wrap: anywhere; }
.time-range { white-space: nowrap; }
.dur { text-align: right; }
@container (max-width: 472px) {
  .usage h3 { margin-top: var(--gap); }
  .usage .activity-row { grid-template-columns: var(--u-3) minmax(0, 1fr) auto; }
  .time-range { grid-column: 2; }
  .dur { grid-column: 3; grid-row: 1 / 3; }
}
@container (max-width: 360px) {
  .usage section { display: block; }
  .usage h3 { margin: 0; padding-top: var(--gap); }
}
</style>
