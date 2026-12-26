<script setup lang="ts">
/** Public filter UI. In: the value and the colour reset set. Out: the next value, and apply when the user leaves. */
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useDismiss } from "../../composables/useDismiss";
import { pickerMotionCssVars } from "../../lib/motion/pickerMotion";
import FilterSwatch from "./FilterSwatch.vue";
import Icon from "../ui/Icon.vue";
import DatePicker from "../ui/DatePicker.vue";
import TimePicker from "../ui/TimePicker.vue";
import DurationRuler from "./DurationRuler.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import {
  DURATION_MINUTE_CAP,
  completeDayPair,
  completeTimePair,
  setDayPair,
  emptyUsageFilter,
  type UsageFilterState,
} from "../../lib/filter/usageFilter";

const motion = pickerMotionCssVars();

const props = defineProps<{
  modelValue: UsageFilterState;
  defaultColours: string[];
}>();

const emit = defineEmits<{
  "update:modelValue": [v: UsageFilterState];
  apply: [by: "pointer" | "key"];
}>();

const root = ref<HTMLElement | null>(null);
const dayPair = ref<HTMLElement | null>(null);
const timePair = ref<HTMLElement | null>(null);
const calendarOpen = ref(false);

function showCalendar(open: boolean) {
  calendarOpen.value = open;
  if (open && root.value) root.value.scrollTop = 0;
}

function patch(partial: Partial<UsageFilterState>) {
  emit("update:modelValue", { ...props.modelValue, ...partial });
}

function fillDayIfNeeded() {
  const next = completeDayPair(props.modelValue.dayFrom, props.modelValue.dayTo);
  if (
    next.dayFrom !== props.modelValue.dayFrom ||
    next.dayTo !== props.modelValue.dayTo
  ) {
    patch(next);
  }
}

function fillTimeIfNeeded() {
  const next = completeTimePair(props.modelValue.timeFrom, props.modelValue.timeTo);
  if (
    next.timeFrom !== props.modelValue.timeFrom ||
    next.timeTo !== props.modelValue.timeTo
  ) {
    patch(next);
  }
}

function setDay(which: "from" | "to", iso: string) {
  patch(setDayPair(props.modelValue.dayFrom, props.modelValue.dayTo, which, iso));
}

function setTime(which: "from" | "to", hm: string) {
  if (which === "from") patch({ timeFrom: hm });
  else patch({ timeTo: hm });
}

function toggleColour(hex: string) {
  const next = new Set(selected.value);
  if (!next.delete(hex)) next.add(hex);
  patch({ selectedColours: [...next] });
}

const selected = computed(() => new Set(props.modelValue.selectedColours.map(c => c.toUpperCase())));
// Retain any colours already in use outside today's standard palette, even when deselected.
const palette = computed(() => [...new Set([...COLOUR_CYCLE, ...props.defaultColours])]);

const durMinText = computed(() => {
  const n = props.modelValue.durationMin;
  if (n == null || n <= 0) return "0";
  return String(n);
});

const durMaxText = computed(() => {
  const n = props.modelValue.durationMax;
  if (n == null || n > DURATION_MINUTE_CAP) return ">120";
  return String(n);
});

function leavePairs(e?: Event) {
  const target = e?.target as Node | null;
  if (!target || !dayPair.value?.contains(target)) fillDayIfNeeded();
  if (!target || !timePair.value?.contains(target)) fillTimeIfNeeded();
}

function apply(by: "pointer" | "key") {
  if (!root.value) return;
  leavePairs();
  emit("apply", by);
}

defineExpose({ apply });

const dismissal = useDismiss({
  inside: t => !!root.value?.contains(t) || !!t.closest("[data-filter-toggle], .panel-handle"),
  dismiss(by) {
    // The field handles the first Escape. On an outside press let its own listener
    // confirm the draft (or the duration input blur) before unmounting the panel.
    if (by === "key" && root.value?.querySelector('[role="spinbutton"]')) return;
    if (by === "pointer") requestAnimationFrame(() => apply(by));
    else apply(by);
  },
});

onMounted(() => dismissal.listen(true));
onUnmounted(() => dismissal.listen(false));

function setDur(which: "min" | "max", raw: string) {
  const t = raw.trim();
  if (which === "min") {
    if (t === "") {
      patch({ durationMin: null });
      return;
    }
    const n = Number(t);
    if (!Number.isFinite(n)) return;
    patch({ durationMin: n <= 0 ? null : n });
    return;
  }
  if (t === "" || t === ">" || t === ">120") {
    patch({ durationMax: null });
    return;
  }
  const n = Number(t);
  if (!Number.isFinite(n)) return;
  patch({ durationMax: n > DURATION_MINUTE_CAP ? null : n });
}

function resetDay() {
  patch({ dayFrom: null, dayTo: null });
}
function resetTime() {
  patch({ timeFrom: null, timeTo: null });
}
function resetType() {
  patch({ includeLine: true, includeDot: true });
}
function resetDur() {
  patch({ durationMin: null, durationMax: null });
}
function resetColour() {
  patch({ selectedColours: [...props.defaultColours] });
}
function resetAll() {
  emit("update:modelValue", {
    ...emptyUsageFilter(),
    selectedColours: [...props.defaultColours],
  });
}
</script>

<template>
  <div ref="root" class="filter surface-float panel-scroll" role="group" aria-label="Activity filters"
    :style="motion" @pointerdown="leavePairs" @focusin="leavePairs">
    <header class="subj">
      <span class="heading">Filters</span>
      <button type="button" class="icon-btn quiet reset-all" aria-label="Reset all filters" @click="resetAll">
        <Icon name="reset" />Reset all
      </button>
    </header>

    <section ref="dayPair" class="block">
      <div class="subj">
        <span class="lab">Day</span>
        <button type="button" class="icon-btn quiet" aria-label="Reset day" title="Reset day" @click="resetDay">
          <Icon name="reset" />
        </button>
      </div>
      <!-- One row each, labels inline, like Time (V3.4 T53 Q7); each calendar shades the pair (Q6). -->
      <div>
        <div class="pair-row">
          <span class="cap">From</span>
          <DatePicker
            look="filter"
            @open-change="showCalendar"
            :model-value="modelValue.dayFrom"
            :other="modelValue.dayTo"
            label="Day from"
            nullable
            @update:model-value="setDay('from', $event)"
          />
        </div>
        <div class="pair-row">
          <span class="cap">To</span>
          <DatePicker
            look="filter"
            @open-change="showCalendar"
            :model-value="modelValue.dayTo"
            :other="modelValue.dayFrom"
            label="Day to"
            nullable
            @update:model-value="setDay('to', $event)"
          />
        </div>
      </div>
    </section>

    <div v-show="!calendarOpen">
      <section ref="timePair" class="block">
        <div class="subj">
          <span class="lab">Time</span>
          <button type="button" class="icon-btn quiet" aria-label="Reset time" title="Reset time" @click="resetTime">
            <Icon name="reset" />
          </button>
        </div>
        <!-- One row each, labels inline (V3.4 T52): a time picker needs 176px, more than a column. -->
        <div>
          <div class="pair-row">
            <span class="cap">From</span>
            <TimePicker
              :model-value="modelValue.timeFrom"
              label="Time from"
              nullable
              @update:model-value="setTime('from', $event)"
            />
          </div>
          <div class="pair-row">
            <span class="cap">To</span>
            <TimePicker
              :model-value="modelValue.timeTo"
              label="Time to"
              nullable
              @update:model-value="setTime('to', $event)"
            />
          </div>
        </div>
      </section>

      <section class="block">
        <div class="subj">
          <span class="lab">Event type</span>
          <button type="button" class="icon-btn quiet" aria-label="Reset event type" title="Reset event type" @click="resetType">
            <Icon name="reset" />
          </button>
        </div>
        <div class="checks">
          <label>
            <input
              type="checkbox"
              :checked="modelValue.includeLine"
              @change="
                patch({ includeLine: ($event.target as HTMLInputElement).checked })
              "
            />
            Line (Doing)
          </label>
          <label>
            <input
              type="checkbox"
              :checked="modelValue.includeDot"
              @change="
                patch({ includeDot: ($event.target as HTMLInputElement).checked })
              "
            />
            Dot
          </label>
        </div>
      </section>

      <section class="block">
        <div class="subj">
          <span class="lab">Duration</span>
          <button type="button" class="icon-btn quiet" aria-label="Reset duration" title="Reset duration" @click="resetDur">
            <Icon name="reset" />
          </button>
        </div>
        <div class="dur">
          <span class="cap">Min</span>
          <span />
          <span class="cap end">Max</span>
          <input
            class="inp"
            aria-label="Minimum minutes"
            :value="durMinText"
            @change="setDur('min', ($event.target as HTMLInputElement).value)"
          />
          <DurationRuler
            :min="modelValue.durationMin"
            :max="modelValue.durationMax"
            @update:min="patch({ durationMin: $event })"
            @update:max="patch({ durationMax: $event })"
          />
          <input
            class="inp"
            aria-label="Maximum minutes"
            :value="durMaxText"
            @change="setDur('max', ($event.target as HTMLInputElement).value)"
          />
        </div>
      </section>

      <section class="block">
        <div class="subj">
          <span class="lab">Colour</span>
          <span class="cap count" aria-live="polite">{{ selected.size }} of {{ palette.length }} selected</span>
          <button type="button" class="icon-btn quiet" aria-label="Reset colour" title="Reset colour" @click="resetColour">
            <Icon name="reset" />
          </button>
        </div>
        <div class="palette">
          <FilterSwatch v-for="hex in palette" :key="hex" :colour="hex"
            :selected="selected.has(hex)" @click="toggleColour(hex)" />
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped>
.filter {
  height: 100%;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: calc(var(--pad) - 1px);
  font-size: var(--size-body);
  line-height: var(--lh-body);
  color: var(--color-text);
  --field-inset: calc(5 * var(--unit));
}
.heading {
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: var(--tracking-label);
  color: var(--color-text-muted);
  text-transform: uppercase;
}
.icon-btn.reset-all {
  width: auto;
  gap: var(--gap);
  font: inherit;
}
.block { margin-top: var(--pad); }
.subj {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--gap);
  height: var(--u-3);
}
.lab { font-weight: 700; }
.cap {
  font-size: var(--size-label);
  color: var(--color-text-muted);
}
.end { text-align: right; }
.count { margin-right: auto; font-variant-numeric: tabular-nums; }
.pair-row {
  display: grid;
  grid-template-columns: calc(var(--field-inset) - var(--gap)) minmax(0, 1fr);
  gap: var(--gap);
  align-items: center;
  margin-top: var(--gap);
}
.pair-row:first-child { --next-field: calc(var(--u-4) + var(--gap)); }
.inp {
  width: calc(7 * var(--unit));
  border-radius: var(--radius-control);
  height: var(--u-3);
  padding: 0 var(--gap);
  font: inherit;
  font-variant-numeric: tabular-nums;
  background: var(--color-bg);
  color: var(--color-text);
  corner-shape: var(--corner-shape);
}
.checks, .checks label {
  display: flex;
  align-items: center;
  gap: var(--gap);
}
.checks { gap: var(--u-3); margin-top: var(--gap); height: var(--u-3); }
.checks label, .checks input { cursor: pointer; }
.checks input { width: var(--u-2); height: var(--u-2); margin: 0; accent-color: var(--color-accent); }
.dur {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  gap: var(--gap) var(--pad);
  margin-top: var(--gap);
  align-items: center;
}
.palette {
  display: grid;
  margin-top: var(--gap);
  grid-template-columns: repeat(7, 1fr);
  row-gap: var(--gap);
}
@container (height < 560px) {
  .filter { padding-block: calc(var(--gap) - 1px); }
  .block { margin-top: var(--gap); }
}
</style>
