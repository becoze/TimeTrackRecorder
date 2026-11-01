<script setup lang="ts">
import UsageFilterPanel from "../filter/UsageFilterPanel.vue";
import { vGridAnchor, vGridBlock } from "../../composables/gridPlacement";
import Chevron from "../ui/Chevron.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import { isDotUtc } from "../../lib/timeline/aoInterval";
import type { UsageFilterState } from "../../lib/filter/usageFilter";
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
  askDelete: [id: number];
  toggleColourPick: [id: number];
}>();

const id = () => props.category.id;
</script>

<template>
  <div v-grid-block class="panel surface-float">
    <div class="chrome">
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        @click="emit('togglePanel', category)"
      >
        ×
      </button>
      <button
        type="button"
        class="icon-btn trash"
        aria-label="Delete tag"
        @click="emit('askDelete', id())"
      >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <path
            d="M3.5 4h9M6.2 4V3.2h3.6V4M5.2 4.2l.5 8.3h4.6l.5-8.3"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>
    <div class="field-row" data-name-row>
      <label class="inline name">
        Name:
        <input
          class="inp"
          :value="category.name"
          @change="
            emit(
              'updateName',
              id(),
              ($event.target as HTMLInputElement).value,
            )
          "
        />
      </label>
    </div>
    <div class="field-row">
      <div class="inline colour" data-colour-pick>
        Colour:
        <button
          type="button"
          class="swatch-one"
          :style="{ background: category.colour || 'var(--color-border)' }"
          @click="emit('toggleColourPick', id())"
        />
        <div v-if="colourPickFor === id()" v-grid-anchor="{ align: 'start' }" class="swatches surface-float">
          <button
            v-for="hex in COLOUR_CYCLE"
            :key="hex"
            type="button"
            class="swatch"
            :style="{ background: hex }"
            @click="emit('updateColour', id(), hex)"
          />
        </div>
      </div>
    </div>
    <div class="used-row">
      <button type="button" class="used" @click="emit('toggleUsage', id())">
        Used: {{ filteredUsage(id()).length }} times
        <span class="fold">
          <Chevron :dir="usageOpen[id()] ? 'up' : 'down'" />
        </span>
      </button>
      <button
        v-if="usageOpen[id()]"
        type="button"
        class="filt"
        data-filter-toggle
        title="Filter"
        @click="emit('toggleFilter', id())"
      >
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
          <path
            d="M2 3h12L9.5 8.5V13l-3 1.5V8.5L2 3z"
            fill="currentColor"
          />
        </svg>
      </button>
      <UsageFilterPanel
        v-if="usageOpen[id()] && filterOpen === id() && filters[id()]"
        v-grid-anchor="{ align: 'end' }"
        class="filter-pop"
        :model-value="filters[id()]"
        :default-colours="defaultColours"
        @update:model-value="emit('updateFilter', id(), $event)"
        @apply="emit('filterApply', id())"
      />
    </div>
    <ul
      v-if="usageOpen[id()] && filteredUsage(id()).length"
      class="usage"
    >
      <li
        v-for="ao in filteredUsage(id())"
        :key="ao.id"
        @click="emit('usageRow', ao.id, $event)"
      >
        <span
          class="ao-mark"
          :class="isDotUtc(ao.start_at, ao.end_at) ? 'dot-mark' : 'line-mark'"
          :style="{ color: ao.colour || 'var(--color-text-muted)' }"
        />
        <span class="dur">{{ usageRow(ao).duration }}</span>
        <span class="when">{{ usageRow(ao).time }}</span>
        <span class="day">{{ usageRow(ao).date }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped src="../../styles/shared/panel.css"></style>

<style scoped>
.used-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
}
.used,
.filt {
  cursor: pointer;
  font: inherit;
  font-size: var(--size-body);
}
.used {
  border: none;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: var(--u-1);
}
.filt {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-left: auto;
  padding: 2px;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
}
.fold {
  display: inline-flex;
  font-size: var(--size-label);
  color: var(--color-text);
}
.filter-pop {
  position: absolute;
  z-index: 8;
  margin: 0;
}
/* 16 squares, wide enough for a full DD/MM/YYYY in each Day field (T25 CHK-11); scoped under the
   row so it outweighs the filter's own `width: min(24rem, 100%)`. */
.used-row .filter-pop {
  width: 16rem;
}
/* One column grid for all rows (rows use it through subgrid): duration and date take their widest
   text, the time takes the rest, so columns line up and never overlap (T25). */
.usage {
  display: grid;
  grid-template-columns: 18px auto minmax(0, 1fr) auto;
  column-gap: var(--u-1);
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  max-height: calc(7 * var(--control-h));
  overflow-x: hidden;
  overflow-y: auto;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
  scrollbar-color: var(--color-text-muted) transparent;
}
.usage::-webkit-scrollbar {
  width: 4px;
}
.usage::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}
.usage::-webkit-scrollbar-thumb {
  background: var(--color-text-muted);
  border-radius: 999px;
}
.usage::-webkit-scrollbar-track {
  background: transparent;
}
.usage li {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
  align-items: center;
  height: var(--control-h);
  font-size: var(--size-label);
  white-space: nowrap;
  cursor: pointer;
  line-height: var(--lh-label);
  font-variant-numeric: tabular-nums;
}
/* Zebra rows (blueprint §13 row 5); an odd row is also the surface its AO-mark holes take. */
.usage li:nth-child(odd) {
  --color-surface: var(--color-zebra);
  background: var(--color-zebra);
}
.dur {
  color: var(--color-text);
}
.when,
.day {
  color: var(--color-text-muted);
}
.when {
  overflow: hidden;
  text-overflow: ellipsis;
}
.ao-mark {
  flex: 0 0 auto;
  width: 18px;
  height: 12px;
  position: relative;
}
.ao-mark.dot-mark {
  width: 10px;
}
.ao-mark.line-mark::before,
.ao-mark.dot-mark::before {
  content: "";
  position: absolute;
  left: 0;
  top: 1px;
  width: 10px;
  height: 10px;
  box-sizing: border-box;
  border-radius: 999px;
  border: 2px solid currentColor;
  background: var(--color-surface);
  z-index: 1;
}
.ao-mark.line-mark::after {
  content: "";
  position: absolute;
  left: 8px;
  top: 50%;
  width: 10px;
  height: 6px;
  margin-top: -3px;
  background: currentColor;
  border-radius: 1px;
}
</style>
