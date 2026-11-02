<script setup lang="ts">
/** Public filter UI. In: the value and the colour reset set. Out: the next value, and apply when the user leaves. */
import { computed, onMounted, onUnmounted, ref } from "vue";
import Chevron from "../ui/Chevron.vue";
import TimeScroller from "./TimeScroller.vue";
import CalendarRange from "./CalendarRange.vue";
import Icon from "../ui/Icon.vue";
import { vGridAnchor } from "../../composables/gridPlacement";
import DurationRuler from "./DurationRuler.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import { isoToDmy, parseDayInput } from "../../lib/filter/dateFormat";
import {
  DURATION_MINUTE_CAP,
  completeDayPair,
  completeTimePair,
  emptyUsageFilter,
  parseHm,
  type UsageFilterState,
} from "../../lib/filter/usageFilter";

const ROW1_CAP = 9;

const props = defineProps<{
  modelValue: UsageFilterState;
  defaultColours: string[];
}>();

const emit = defineEmits<{
  "update:modelValue": [v: UsageFilterState];
  apply: [];
}>();

const root = ref<HTMLElement | null>(null);
const dayPair = ref<HTMLElement | null>(null);
const timePair = ref<HTMLElement | null>(null);
const calFor = ref<"from" | "to" | null>(null);
const clockFor = ref<"from" | "to" | null>(null);
const colourOpen = ref(false);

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

function onDayPick(iso: string) {
  const f = props.modelValue;
  if (!f.dayFrom || (f.dayFrom && f.dayTo)) {
    patch({ dayFrom: iso, dayTo: null });
    return;
  }
  const a = f.dayFrom;
  const lo = a <= iso ? a : iso;
  const hi = a <= iso ? iso : a;
  patch({ dayFrom: lo, dayTo: hi });
}

function parseHmToMin(raw: string | null): number {
  return parseHm(raw) ?? 0;
}

function minToHm(n: number): string {
  const h = Math.floor(n / 60) % 24;
  const m = n % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function setTime(which: "from" | "to", minutes: number) {
  const hm = minToHm(minutes);
  if (which === "from") patch({ timeFrom: hm });
  else patch({ timeTo: hm });
}

function onTextTime(which: "from" | "to", e: Event) {
  const v = (e.target as HTMLInputElement).value;
  if (which === "from") patch({ timeFrom: v || null });
  else patch({ timeTo: v || null });
}

function onDayText(which: "from" | "to", e: Event) {
  const iso = parseDayInput((e.target as HTMLInputElement).value);
  if (which === "from") patch({ dayFrom: iso });
  else patch({ dayTo: iso });
}

function toggleColour(hex: string) {
  const up = hex.toUpperCase();
  const sel = props.modelValue.selectedColours.map((c) => c.toUpperCase());
  const i = sel.indexOf(up);
  const next = i >= 0 ? sel.filter((c) => c !== up) : [...sel, up];
  patch({ selectedColours: next });
}

function selectedSide(): string[] {
  return props.modelValue.selectedColours.map((c) => c.toUpperCase());
}

function otherSide(): string[] {
  const sel = new Set(selectedSide());
  return COLOUR_CYCLE.map((c) => c.toUpperCase()).filter((c) => !sel.has(c));
}

const row1Selected = computed(() => selectedSide().slice(0, ROW1_CAP));
const row1OtherSlots = computed(() => ROW1_CAP - row1Selected.value.length);
const row1Others = computed(() => otherSide().slice(0, row1OtherSlots.value));
const extraSelected = computed(() => selectedSide().slice(ROW1_CAP));
const extraOthers = computed(() => otherSide().slice(row1OtherSlots.value));
const colourOverflow = computed(
  () => extraSelected.value.length + extraOthers.value.length > 0,
);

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

function isToggle(el: EventTarget | null): boolean {
  return el instanceof Element && !!el.closest("[data-filter-toggle]");
}

function onDocDown(e: PointerEvent) {
  const t = e.target as Node;
  if (dayPair.value && !dayPair.value.contains(t)) {
    fillDayIfNeeded();
    calFor.value = null;
  }
  if (timePair.value && !timePair.value.contains(t)) {
    fillTimeIfNeeded();
    clockFor.value = null;
  }
  if (!root.value) return;
  if (root.value.contains(t)) return;
  if (isToggle(e.target)) return;
  emit("apply");
}

onMounted(() => {
  document.addEventListener("pointerdown", onDocDown, true);
});
onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocDown, true);
});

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
  calFor.value = null;
  patch({ dayFrom: null, dayTo: null });
}
function resetTime() {
  clockFor.value = null;
  patch({ timeFrom: null, timeTo: null });
}
function resetType() {
  patch({ includeLine: true, includeDot: true });
}
function resetDur() {
  patch({ durationMin: null, durationMax: null });
}
function resetColour() {
  colourOpen.value = false;
  patch({ selectedColours: [...props.defaultColours] });
}
function resetAll() {
  calFor.value = null;
  clockFor.value = null;
  colourOpen.value = false;
  emit("update:modelValue", {
    ...emptyUsageFilter(),
    selectedColours: [...props.defaultColours],
  });
}
</script>

<template>
  <div ref="root" class="filter surface-float">
    <button
      type="button"
      class="reset-all"
      title="Reset all filters"
      aria-label="Reset all filters"
      @click="resetAll"
    >
      <Icon name="reset" />
    </button>

    <section ref="dayPair" class="block pair">
      <div class="subj">
        <span class="lab">Day</span>
        <button type="button" class="reset" title="Reset day" @click="resetDay">
          <Icon name="reset" />
        </button>
      </div>
      <div class="cols">
        <label class="field">
          <span class="cap">From</span>
          <input
            :value="isoToDmy(modelValue.dayFrom)"
            class="inp"
            placeholder="DD/MM/YYYY"
            @focus="calFor = 'from'"
            @change="onDayText('from', $event)"
          />
        </label>
        <label class="field">
          <span class="cap">To</span>
          <input
            :value="isoToDmy(modelValue.dayTo)"
            class="inp"
            placeholder="DD/MM/YYYY"
            @focus="calFor = 'to'"
            @change="onDayText('to', $event)"
          />
        </label>
      </div>
      <div v-if="calFor" v-grid-anchor="{ align: 'start' }" class="pop surface-float">
        <CalendarRange
          :from="modelValue.dayFrom"
          :to="modelValue.dayTo"
          @pick="onDayPick"
        />
      </div>
    </section>

    <section ref="timePair" class="block pair">
      <div class="subj">
        <span class="lab">Time</span>
        <button type="button" class="reset" title="Reset time" @click="resetTime">
          <Icon name="reset" />
        </button>
      </div>
      <div class="cols">
        <label class="field">
          <span class="cap">From</span>
          <input
            :value="modelValue.timeFrom ?? ''"
            class="inp"
            placeholder="HH:MM"
            @focus="clockFor = 'from'"
            @input="onTextTime('from', $event)"
          />
        </label>
        <label class="field">
          <span class="cap">To</span>
          <input
            :value="modelValue.timeTo ?? ''"
            class="inp"
            placeholder="HH:MM"
            @focus="clockFor = 'to'"
            @input="onTextTime('to', $event)"
          />
        </label>
      </div>
      <div v-if="clockFor" v-grid-anchor="{ align: 'start' }" class="pop clock-pop surface-float">
        <TimeScroller
          :minutes="
            parseHmToMin(
              clockFor === 'from' ? modelValue.timeFrom : modelValue.timeTo,
            )
          "
          @update:minutes="setTime(clockFor!, $event)"
        />
      </div>
    </section>

    <section class="block">
      <div class="subj">
        <span class="lab">Event type</span>
        <button type="button" class="reset" title="Reset event type" @click="resetType">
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
        <button type="button" class="reset" title="Reset duration" @click="resetDur">
          <Icon name="reset" />
        </button>
      </div>
      <div class="dur">
        <span class="cap">Min</span>
        <span />
        <span class="cap end">Max</span>
        <input
          class="inp short"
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
          class="inp short"
          :value="durMaxText"
          @change="setDur('max', ($event.target as HTMLInputElement).value)"
        />
      </div>
    </section>

    <section class="block last">
      <div class="subj">
        <span class="lab">Colour</span>
        <button type="button" class="reset" title="Reset colour" @click="resetColour">
          <Icon name="reset" />
        </button>
      </div>
      <div class="xfer">
        <div class="xfer-row">
          <div class="side">
            <button
              v-for="hex in row1Selected"
              :key="'s1' + hex"
              type="button"
              class="dot"
              :style="{ background: hex }"
              @click="toggleColour(hex)"
            />
          </div>
          <span class="div" />
          <div class="side grow">
            <button
              v-for="hex in row1Others"
              :key="'o1' + hex"
              type="button"
              class="dot"
              :style="{ background: hex }"
              @click="toggleColour(hex)"
            />
            <button
              v-if="colourOverflow"
              type="button"
              class="more"
              :aria-expanded="colourOpen"
              @click="colourOpen = !colourOpen"
            >
              <Chevron :dir="colourOpen ? 'up' : 'down'" />
            </button>
          </div>
        </div>
        <div v-if="colourOpen && colourOverflow" class="xfer-row">
          <div class="side">
            <button
              v-for="hex in extraSelected"
              :key="'s2' + hex"
              type="button"
              class="dot"
              :style="{ background: hex }"
              @click="toggleColour(hex)"
            />
          </div>
          <span class="div" />
          <div class="side grow">
            <button
              v-for="hex in extraOthers"
              :key="'o2' + hex"
              type="button"
              class="dot"
              :style="{ background: hex }"
              @click="toggleColour(hex)"
            />
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.filter {
  position: relative;
  width: min(24rem, 100%);
  padding: var(--pad);
  padding-top: var(--u-4);
  font-size: var(--size-body);
  color: var(--color-text);
}
.reset-all {
  position: absolute;
  top: var(--u-1);
  right: var(--u-1);
  display: inline-flex;
  align-items: center;
  height: var(--control-h);
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0 var(--u-1);
  color: var(--color-text);
}
.block {
  margin-bottom: var(--u-2);
}
.block.last {
  margin-bottom: 0;
}
.pair {
  position: relative;
}
.pop {
  position: absolute;
  z-index: 4;
}
.clock-pop {
  padding: var(--u-1) var(--pad) var(--pad);
}
.subj {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--u-1);
}
.lab {
  font-weight: 700;
  font-size: var(--size-body);
}
.reset {
  display: inline-flex;
  align-items: center;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0;
  color: var(--color-text);
}
.cols {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--u-1);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
  min-width: 0;
}
.cap {
  font-size: var(--size-label);
  color: var(--color-text-muted);
}
.cap.end {
  text-align: right;
}
.inp {
  width: 100%;
  box-sizing: border-box;
  border-radius: var(--radius-control);
  height: var(--control-h);
  padding: 0 var(--u-1);
  font: inherit;
  background: var(--color-bg);
  color: var(--color-text);
  corner-shape: var(--corner-shape);
}
.inp.short {
  width: 3.5rem;
}
.checks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--u-2);
}
.checks label {
  display: flex;
  align-items: center;
  gap: var(--u-1);
}
.checks input {
  accent-color: var(--color-accent);
}
.dur {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  grid-template-rows: auto auto;
  column-gap: var(--u-1);
  row-gap: var(--u-1);
  align-items: center;
}
.xfer {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.xfer-row {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  min-height: var(--control-h);
}
.side {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--u-1);
  min-height: var(--control-h);
}
.side.grow {
  flex: 1 1 auto;
}
.dot {
  width: var(--u-2);
  height: var(--u-2);
  border-radius: 999px;
  border: 1px solid var(--color-border);
  padding: 0;
  cursor: pointer;
}
.more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0 2px;
  font-size: var(--size-body);
  line-height: 1;
  color: var(--color-text);
}
.div {
  width: 1px;
  align-self: stretch;
  min-height: var(--u-2);
  background: var(--color-border);
}
</style>
