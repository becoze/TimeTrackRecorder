<script setup lang="ts">
// The date picker (V3.4 T53; Inputs, beside TimePicker): DD/MM/YYYY at Rest; the pen or a click on
// the text grows the field into a month calendar (the time picker's Scroll morph), its top row
// still typeable. Typing and picking edit one draft, live (Q14); it reaches the caller once, on
// confirm: the tick, Enter, or a click or Tab outside; Esc cancels. Rules: lib/time/datePicker.ts;
// the shell it shares with the time picker: composables/usePickerShell.ts, styles/shared/picker.css.
// `look="station"` (V3.4 T59 Q3): on a metro station the date rests as `text` ("Tue 15 Sep",
// "Same day"), with no field and no pen; opening turns it into the DD / MM / YYYY parts while the
// calendar grows at its own width from the text's left edge.
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
import Chevron from "./Chevron.vue";
import Icon from "./Icon.vue";
import PickerFrame from "./PickerFrame.vue";
import { clippingArea, usePickerShell } from "../../composables/usePickerShell";
import { datePickerMotionCssVars } from "../../lib/motion/pickerMotion";
import { boxShift, keepInside } from "../../lib/layout/floatBox";
import { GAP_PX, GRID_PX } from "../../lib/layout/grid";
import {
  closeDate,
  keyDate,
  monthGrid,
  monthLabel,
  moveDraft,
  openDate,
  pageView,
  partText,
  partsOf,
  restDate,
  shouldAdvanceDate,
  spokenDate,
  stepDatePart,
  toDmy,
  todayIso,
  typeDatePart,
  type DateField,
  type DateState,
  type DayCell,
} from "../../lib/time/datePicker";

const FIELDS: readonly DateField[] = ["day", "month", "year"];
const NAMES: Record<DateField, string> = { day: "Day", month: "Month", year: "Year" };
const BLANK: Record<DateField, string> = { day: "DD", month: "MM", year: "YYYY" };
const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];
const FILTER_WEEKDAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
/** The open box (Q8, Q18): the field's width, 18 squares tall. */
const HEIGHT = 288;
const STATION_WIDTH = 16 * GRID_PX;
/** A month slides in from 16px to the side it came from (Q11 D4). */
const PAGE_PX = 16;
/** Progress settles within a thousandth (the shell's springs). */
const REST = 0.001;
const ARROWS: Record<string, 1 | -1> = { ArrowUp: 1, ArrowDown: -1 };

const props = withDefaults(
  defineProps<{
    /** ISO YYYY-MM-DD. */
    modelValue: string | null;
    /** Names the picker for screen readers ("Start date"). */
    label: string;
    /** Empty allowed: Rest shows DD/MM/YYYY in Grey. */
    nullable?: boolean;
    disabled?: boolean;
    /** The other end of a range (the filter, Q6): only drawn, as shading. */
    other?: string | null;
    /** In the filter the calendar spans both columns below the From and To fields. */
    look?: "field" | "station" | "filter";
    /** A station's rest text. */
    text?: string;
  }>(),
  { nullable: false, disabled: false, other: null, look: "field", text: "" },
);

const station = props.look === "station";

const emit = defineEmits<{
  "update:modelValue": [value: string];
  "open-change": [open: boolean];
}>();

const frame = ref<InstanceType<typeof PickerFrame> | null>(null);
const root = computed(() => frame.value?.root ?? null);
const hitEl = ref<HTMLButtonElement | null>(null);
const gridEl = ref<HTMLElement | null>(null);
const inputs: Partial<Record<DateField, HTMLInputElement | null>> = {};
const spans: Partial<Record<DateField, HTMLElement | null>> = {};

const today = ref(todayIso());
const state = ref<DateState>(restDate(props.modelValue, today.value));
const isOpen = computed(() => state.value.mode !== "rest");
watch(
  () => props.modelValue,
  (v) => {
    if (!isOpen.value) state.value = restDate(v, today.value);
  },
);

const shell = usePickerShell({ root, hit: hitEl, fields: FIELDS, close });

const blank = computed(() => !isOpen.value && props.modelValue == null && props.nullable);
const texts = reactive<Record<DateField, string>>({ day: "", month: "", year: "" });

function restText(field: DateField): string {
  return blank.value ? BLANK[field] : partText(state.value.draft, field);
}

function syncTexts(except?: DateField) {
  for (const f of FIELDS) if (f !== except) texts[f] = partText(state.value.draft, f);
}

const shift = ref(0);
const shiftX = ref(0);
const pageFrom = ref(0);
const dateVars = datePickerMotionCssVars();
const style = computed(() => ({
  ...shell.style.value,
  ...dateVars,
  ...(shell.still.value ? { "--dp-slide-ms": "0ms", "--dp-page-ms": "0ms" } : {}),
  "--shift-y": `${shift.value}px`,
  "--station-width": `${STATION_WIDTH}px`,
  "--shift-x": `${shiftX.value}px`,
  "--dp-page-from": `${pageFrom.value}px`,
}));

const grid = computed(() => monthGrid(state.value.view, state.value.draft, today.value, props.other));

/** Where the draft's box sits in the grid, or null when its month is not on show (Q13, D5). */
const mark = computed(() => {
  for (const [row, week] of grid.value.entries()) {
    const col = week.findIndex((c) => c.iso === state.value.draft);
    if (col >= 0) return { "--row": String(row), "--col": String(col) };
  }
  return null;
});

function dayClass(c: DayCell) {
  return {
    on: c.iso === state.value.draft,
    "end-other": c.end && c.iso !== state.value.draft,
    mid: c.mid,
    "tail-l": c.tailL,
    "tail-r": c.tailR,
    "cap-l": c.capL,
    "cap-r": c.capR,
    today: c.today,
  };
}

/** Moving the draft moves the calendar to its month, sliding in from the side it came from. */
function setDraft(iso: string, except?: DateField) {
  const was = state.value.view;
  state.value = moveDraft(state.value, iso);
  if (state.value.view !== was) pageFrom.value = state.value.view > was ? PAGE_PX : -PAGE_PX;
  syncTexts(except);
}

function page(months: 1 | -1) {
  pageFrom.value = months * PAGE_PX;
  state.value = pageView(state.value, months);
}

function measureShift() {
  if (!root.value) return;
  const field = root.value.getBoundingClientRect();
  const area = clippingArea(root.value);
  shift.value = boxShift(field, area, HEIGHT);
  if (station) shiftX.value = keepInside(0, STATION_WIDTH, field.left, area, GAP_PX);
}

function focusPart(field: DateField) {
  inputs[field]?.focus();
  inputs[field]?.select();
}

function open(field: DateField) {
  if (props.disabled) return;
  today.value = todayIso();
  shell.begin();
  pageFrom.value = 0;
  state.value = openDate(props.modelValue, today.value, field);
  syncTexts();
  if (props.look !== "filter") measureShift();
  shell.moveTo("open");
  emit("open-change", true);
  void nextTick(() => focusPart(field));
}

function close(how: "confirm" | "cancel", refocus: boolean) {
  if (!isOpen.value) return;
  const result = closeDate(state.value, how, props.modelValue, today.value);
  state.value = result.state;
  shell.end(refocus);
  emit("open-change", false);
  if (result.emit !== undefined) emit("update:modelValue", result.emit);
}

/** Rest: the part under the pointer opens, typing there (Q15b); the keyboard opens on the day. */
function partAt(x: number): DateField {
  if (x >= (spans.year?.getBoundingClientRect().left ?? Infinity)) return "year";
  if (x >= (spans.month?.getBoundingClientRect().left ?? Infinity)) return "month";
  return "day";
}

function onHit(e: MouseEvent) {
  open(e.detail === 0 ? "day" : partAt(e.clientX));
}

function onEndButton() {
  if (isOpen.value) close("confirm", true);
  else open("day");
}

function onInput(field: DateField, e: Event) {
  const input = e.target as HTMLInputElement;
  const typed = typeDatePart(state.value.draft, input.value, field);
  input.value = typed.text;
  texts[field] = typed.text;
  if (typed.draft !== state.value.draft) setDraft(typed.draft, field);
  if (typed.over) shell.shake(field);
  const next = FIELDS[FIELDS.indexOf(field) + 1];
  if (next && shouldAdvanceDate(typed.text, field)) focusPart(next);
}

function onPartFocus(field: DateField, e: FocusEvent) {
  state.value = { ...state.value, field };
  (e.target as HTMLInputElement).select();
}

function onPartKey(e: KeyboardEvent) {
  const field = state.value.field;
  const dir = ARROWS[e.key];
  if (dir) {
    e.preventDefault();
    setDraft(stepDatePart(state.value.draft, field, dir));
    texts[field] = partText(state.value.draft, field);
    return;
  }
  const prev = FIELDS[FIELDS.indexOf(field) - 1];
  if (e.key === "Backspace" && prev && texts[field] === "") {
    e.preventDefault();
    focusPart(prev);
  }
}

function pick(iso: string) {
  setDraft(iso);
}

function onGridKey(e: KeyboardEvent) {
  const next = keyDate(state.value.draft, e.key);
  if (!next) return;
  e.preventDefault();
  setDraft(next);
  void nextTick(() => gridEl.value?.querySelector<HTMLElement>("[tabindex='0']")?.focus());
}

function onKeydown(e: KeyboardEvent) {
  if (!isOpen.value || shell.onKey(e)) return;
  const target = e.target as HTMLElement;
  if (target.tagName === "INPUT") onPartKey(e);
  else if (gridEl.value?.contains(target)) onGridKey(e);
}

const restLabel = computed(() => (blank.value ? "empty" : toDmy(state.value.draft)));

function partValue(field: DateField): number {
  const { y, m, d } = partsOf(state.value.draft);
  if (field === "day") return d;
  return field === "month" ? m : y;
}

onBeforeUnmount(() => shell.stop());
</script>

<template>
  <PickerFrame
    ref="frame"
    class="dp"
    :class="{ 'dp--station': station, 'dp--filter': look === 'filter' }"
    :label="label"
    :raised="shell.motion.grow > REST"
    :muted="disabled || blank"
    :style="style"
    @keydown="onKeydown"
  >
    <template v-if="station" #sizer><span class="dp__text">{{ text }}</span></template>
    <span v-if="station && !isOpen" class="dp__text" aria-hidden="true">{{ text }}</span>
    <template v-for="(f, i) in station && !isOpen ? [] : FIELDS" :key="f">
      <span v-if="i > 0" class="picker__sep dp__sep" aria-hidden="true">/</span>
      <div class="picker__seg picker__seg--num" :class="`dp__seg--${f}`">
        <input
          v-if="isOpen"
          :ref="(el) => (inputs[f] = el as HTMLInputElement | null)"
          class="picker__num picker__input"
          inputmode="numeric"
          role="spinbutton"
          :aria-label="NAMES[f]"
          :aria-valuenow="partValue(f)"
          :value="texts[f]"
          @input="onInput(f, $event)"
          @focus="onPartFocus(f, $event)"
        />
        <span
          v-else
          :ref="(el) => (spans[f] = el as HTMLElement | null)"
          class="picker__num"
          aria-hidden="true"
        >
          {{ restText(f) }}
        </span>
      </div>
    </template>
    <span class="picker__fill" />
    <div v-if="!disabled && (!station || isOpen)" class="picker__seg picker__seg--end">
      <button
        type="button"
        class="picker__btn icon-btn"
        :aria-label="isOpen ? 'Confirm date' : 'Edit date'"
        :title="isOpen ? 'Confirm date' : 'Edit date'"
        @click="onEndButton"
      >
        <Icon morph :name="isOpen ? 'success' : 'pen'" />
      </button>
    </div>
    <button
      v-if="!isOpen"
      ref="hitEl"
      type="button"
      class="picker__hit"
      :class="{ 'picker__hit--full': disabled || station }"
      :disabled="disabled"
      :aria-label="`${label}, ${restLabel}`"
      @click="onHit"
    />
    <template #below>
      <div v-if="isOpen" class="dp__cal">
        <div class="dp__head">
          <button
            type="button"
            class="dp__nav icon-btn"
            aria-label="Previous month"
            title="Previous month"
            @click="page(-1)"
          >
            <Chevron dir="left" />
          </button>
          <span>{{ monthLabel(state.view) }}</span>
          <button
            type="button"
            class="dp__nav icon-btn"
            aria-label="Next month"
            title="Next month"
            @click="page(1)"
          >
            <Chevron dir="right" />
          </button>
        </div>
        <div class="dp__dow" aria-hidden="true">
          <span v-for="(w, i) in look === 'filter' ? FILTER_WEEKDAYS : WEEKDAYS" :key="i">{{ w }}</span>
        </div>
        <div
          :key="state.view"
          ref="gridEl"
          class="dp__weeks"
          role="grid"
          :aria-label="monthLabel(state.view)"
        >
          <span v-if="mark" class="dp__mark" :style="mark" aria-hidden="true" />
          <div v-for="(week, wi) in grid" :key="wi" class="dp__week" role="row">
            <button
              v-for="(c, ci) in week"
              :key="ci"
              type="button"
              role="gridcell"
              class="dp__day"
              :class="dayClass(c)"
              :disabled="!c.iso"
              :tabindex="c.iso === state.draft ? 0 : -1"
              :aria-label="c.iso ? spokenDate(c.iso) : undefined"
              :aria-selected="c.iso === state.draft"
              :aria-current="c.today ? 'date' : undefined"
              @click="c.iso && pick(c.iso)"
            >
              <span v-if="c.end && c.iso !== state.draft" class="dp__box" aria-hidden="true" />
              <span class="dp__n">{{ c.day ?? "" }}</span>
            </button>
          </div>
        </div>
      </div>
    </template>
  </PickerFrame>
</template>

<style scoped>
/* Geometry (Q7, Q8, E1): "07 / 11 / 2026" at Rest, the same parts typeable when open; the box
   keeps the field's width and grows down to 288, so the tick never moves sideways (Q18); it moves
   up by --shift-y only to stay inside its pane; the field row stays on top. */
.dp {
  min-width: 176px;
  --day-height: var(--u-3);
  --week-gap: var(--gap);
  --box-top: calc(var(--grow) * var(--shift-y));
  --box-height: calc(32px + 256px * var(--grow));
  --row-pad: var(--u-1);
}
.dp__seg--day,
.dp__seg--month {
  width: var(--u-3);
}
.dp__seg--year {
  width: 40px;
}
.dp__sep {
  width: var(--u-1);
}
.dp__seg--day .picker__num {
  transform: translateX(calc(var(--sway) + var(--shake-day)));
}
.dp__seg--month .picker__num {
  transform: translateX(calc(var(--sway) + var(--shake-month)));
}
.dp__seg--year .picker__num {
  transform: translateX(calc(var(--sway) + var(--shake-year)));
}
/* The calendar (Q8): under the field row, fading in as the box grows. */
.dp__cal {
  position: absolute;
  left: var(--u-1);
  right: var(--u-1);
  top: calc(var(--picker-row, var(--u-4)) + var(--u-1));
  opacity: var(--grow);
}
.dp__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--u-3);
  margin-bottom: var(--u-1);
  font-weight: 700;
}
.dp__nav {
  width: var(--u-3);
  height: var(--u-3);
}
.dp__dow {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  height: var(--u-2);
  margin-bottom: var(--u-1);
  font-size: var(--size-label);
  line-height: var(--lh-label);
  color: var(--color-text-muted);
  text-align: center;
}
/* Six weeks always; a new month slides in from the side it came from (D4). */
.dp__weeks {
  position: relative;
  display: grid;
  grid-template-rows: repeat(6, var(--day-height));
  row-gap: var(--week-gap);
  animation: dp-page var(--dp-page-ms) var(--dp-page-ease);
}
@keyframes dp-page {
  from {
    transform: translateX(var(--dp-page-from));
    opacity: 0;
  }
  to {
    transform: none;
    opacity: 1;
  }
}
.dp__week {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
}
.dp__day {
  position: relative;
  height: var(--day-height);
  border: 0;
  padding: 0;
  background: transparent;
  font: inherit;
  color: var(--color-text);
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
.dp__day:disabled {
  cursor: default;
}
.dp__day:focus-visible {
  outline-offset: -2px;
}
.dp__n {
  position: relative;
  z-index: 2;
}
.dp__day.on .dp__n,
.dp__day.end-other .dp__n {
  color: var(--color-on-accent);
}
/* The range (Q6): Base between the ends, half a cell behind each end, rounded at a week's edge. */
.dp__day.mid {
  background: var(--color-bg);
}
.dp__day.tail-l::before,
.dp__day.tail-r::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  width: 50%;
  background: var(--color-bg);
}
.dp__day.tail-l::before {
  left: 0;
}
.dp__day.tail-r::before {
  right: 0;
}
.dp__day.mid.cap-r,
.dp__day.tail-r.cap-r::before {
  border-top-right-radius: var(--radius-control);
  border-bottom-right-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.dp__day.mid.cap-l,
.dp__day.tail-l.cap-l::before {
  border-top-left-radius: var(--radius-control);
  border-bottom-left-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
/* The picked day and the range's other end (Q13): an Ink box filling the cell, soft corners. The
   draft's box slides from day to day within a month (D5). */
.dp__box,
.dp__mark {
  position: absolute;
  z-index: 1;
  background: var(--color-accent);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.dp__box {
  inset: 0;
}
.dp__mark {
  top: 0;
  left: 0;
  width: calc(100% / 7);
  height: var(--day-height);
  transform: translate(calc(var(--col) * 100%), calc(var(--row) * (var(--day-height) + var(--week-gap))));
  transition: transform var(--dp-slide-ms) var(--dp-slide-ease);
}
/* Today (Q5): a Red bar just under its cell. */
.dp__day.today::after {
  content: "";
  position: absolute;
  z-index: 2;
  left: 50%;
  top: calc(100% + 2px);
  width: var(--u-2);
  height: 2px;
  transform: translateX(-50%);
  background: var(--color-mark);
}
/* A station (T59 Q3): the date as a quiet label at rest (Label size, Bold, uppercase, Grey,
   underlined), on a 24px row; opening turns it into 13 Bold parts and grows a box 256px wide
   from the text, moving left just enough to keep the tick and last column in the pane. */
.dp.dp--station {
  --picker-row: var(--u-3);
  --picker-fill: transparent;
  --row-pad: calc(var(--u-1) * var(--grow));
  --box-height: calc(var(--picker-row) + 256px * var(--grow));
  --box-right: auto;
  --box-left: calc(var(--grow) * var(--shift-x));
  --box-width: calc(100% + (var(--station-width) - 100%) * var(--grow));
  min-width: 0;
  width: max-content;
}
/* Keep the month inside the picker for focus and outside presses. Only its visible
   box reaches across the label column. The input and tick stay in their row. */
.dp--filter {
  --box-height: var(--u-4);
  --day-height: calc(5 * var(--unit));
}
.dp--filter :deep(.picker__box) { overflow: visible; }
.dp--filter .dp__cal {
  top: calc(100% + var(--next-field, 0px));
  left: calc(-1 * var(--field-inset));
  right: 0;
  padding-top: calc(5 * var(--unit));
  clip-path: inset(0 0 calc((1 - var(--grow)) * 100% - var(--gap)) 0);
}
.dp--filter .dp__head {
  height: var(--u-4);
  gap: var(--gap);
  font-size: var(--size-section);
}
.dp--filter .dp__head span { order: -1; margin-right: auto; }
.dp--filter .dp__nav { width: var(--u-4); height: var(--u-4); }
.dp--filter .dp__dow { align-items: center; height: var(--u-3); font-weight: 700; }
.dp--filter .dp__day:is(.on, .end-other) { font-weight: 700; }
.dp--filter .dp__day:enabled:hover:not(.on, .end-other) {
  background: var(--color-border);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
@container (height < 560px) {
  .dp--filter { --day-height: var(--u-4); --week-gap: 0px; }
  .dp--filter .dp__cal { padding-top: var(--pad); }
  .dp--filter .dp__day.today::after { top: auto; bottom: 0; }
}
.dp__text {
  font-size: var(--size-label);
  line-height: var(--lh-label);
  font-weight: 700;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  white-space: nowrap;
  color: var(--color-text-muted);
  border-bottom: 1px solid var(--color-border);
}
.dp--station.picker--muted .dp__text {
  border-bottom-color: transparent;
}
.dp--station .picker__num {
  font-weight: 700;
}
</style>

<style scoped src="../../styles/shared/picker.css"></style>

<style scoped src="../../styles/shared/icon-button.css"></style>
