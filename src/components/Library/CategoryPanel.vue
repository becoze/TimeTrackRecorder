<script setup lang="ts">
import UsageFilterPanel from "../filter/UsageFilterPanel.vue";
import Chevron from "../ui/Chevron.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import { isDotUtc } from "../../lib/timeline/aoInterval";
import { defaultSelectedColours } from "../../lib/filter/usageFilter";
import type { UsageFilterState } from "../../lib/filter/usageFilter";
import type { ActivityObject } from "../../lib/models/types";
import type { Category } from "../../lib/models/types";

const props = defineProps<{
  category: Category;
  usages: Record<number, ActivityObject[]>;
  filters: Record<number, UsageFilterState>;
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
  jump: [id: number];
  askDelete: [id: number];
  toggleColourPick: [id: number];
}>();

const id = () => props.category.id;
</script>

<template>
  <div class="panel">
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
        aria-label="Delete category"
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
          :style="{ background: category.colour || '#ccc' }"
          @click="emit('toggleColourPick', id())"
        />
        <div v-if="colourPickFor === id()" class="swatches">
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
        v-if="filterOpen === id() && filters[id()]"
        class="filter-pop"
        :model-value="filters[id()]"
        :default-colours="
          defaultSelectedColours(
            category.colour,
            (usages[id()] ?? []).map((r) => r.colour ?? ''),
          )
        "
        @update:model-value="emit('updateFilter', id(), $event)"
        @apply="emit('filterApply', id())"
      />
    </div>
    <ul
      v-if="usageOpen[id()] && filteredUsage(id()).length"
      class="usage"
    >
      <li v-for="ao in filteredUsage(id())" :key="ao.id">
        <span
          class="ao-mark"
          :class="isDotUtc(ao.start_at, ao.end_at) ? 'dot-mark' : 'line-mark'"
          :style="{ color: ao.colour || '#888' }"
        />
        <span class="dur">{{ usageRow(ao).duration }}</span>
        <span class="when">{{ usageRow(ao).time }}</span>
        <span class="day">{{ usageRow(ao).date }}</span>
        <button
          type="button"
          class="go"
          aria-label="Jump to activity"
          @click="emit('jump', ao.id)"
        >
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path
              d="M5 3.7c0-.55.58-.9 1.06-.62l7.1 4.3a.7.7 0 0 1 0 1.24l-7.1 4.3A.7.7 0 0 1 5 12.3V3.7z"
              fill="var(--color-surface)"
              stroke="currentColor"
              stroke-width="1.35"
              stroke-linejoin="round"
            />
          </svg>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.panel {
  position: relative;
  width: 280px;
  max-width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 8px 10px 10px;
  background: var(--color-surface);
  box-shadow: 0 1px 4px color-mix(in srgb, var(--color-text) 18%, transparent);
}
.chrome {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.icon-btn {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
  font: inherit;
  line-height: 1;
  padding: 0;
}
.icon-btn.trash {
  color: #c53030;
}
.field-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  margin-bottom: 10px;
}
.inline {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.inline.name {
  flex: 1 1 auto;
  min-width: 0;
}
.inline.colour {
  position: relative;
  flex: 0 0 auto;
}
.inp {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 4px 6px;
  font: inherit;
}
.swatch-one {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  padding: 0;
  cursor: pointer;
}
.swatches {
  position: absolute;
  z-index: 6;
  top: calc(100% + 4px);
  left: 0;
  width: 10.5rem;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 16px color-mix(in srgb, var(--color-text) 12%, transparent);
}
.swatch {
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 4px;
  cursor: pointer;
}
.used-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
}
.used,
.filt {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  cursor: pointer;
  font: inherit;
  font-size: 12px;
}
.used {
  border: none;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.filt {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 2px 6px;
}
.fold {
  display: inline-flex;
  font-size: 10px;
  color: var(--color-text);
}
.filter-pop {
  position: absolute;
  z-index: 8;
  top: calc(100% + 4px);
  right: 0;
  margin: 0;
}
.usage {
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
  max-height: calc(7 * 1.7rem);
  overflow-x: hidden;
  overflow-y: auto;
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
  grid-template-columns: 18px 4.1rem 4.7rem 4.2rem 22px;
  align-items: center;
  column-gap: 6px;
  height: 1.7rem;
  font-size: 11px;
  white-space: nowrap;
}
.dur {
  color: var(--color-text);
}
.when,
.day {
  color: var(--color-text-muted);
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
.go {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
  line-height: 0;
}
</style>
