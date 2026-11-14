<script setup lang="ts">
// The time picker (V3.4 T52; Inputs, beside TagPicker and SegmentControl): HH:MM after rare-ui's
// duration picker, in the app's look. Rest shows the value; the pen opens Scroll (the field grows
// into two wheels around its row), a click on the digits opens Type (the segments part). Both edit
// a draft that reaches the caller once, on confirm: the tick, Enter, or a click or Tab outside; Esc
// cancels. Rules: lib/time/timePicker.ts; the shell it shares with the date picker (motion,
// outside clicks, keys): composables/usePickerShell.ts and styles/shared/picker.css.
// `look="station"` (V3.4 T59 Q2): the property editor's metro stations. The digits stand at 32/40
// Bold with no field and a Grey pen; Type opens on the number itself, Scroll grows in place with
// 40px rows. Everything else is the same picker.
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import Icon from "./Icon.vue";
import PickerFrame from "./PickerFrame.vue";
import { clippingArea, usePickerShell, type ShellMode } from "../../composables/usePickerShell";
import { useTimeWheel } from "../../composables/useTimeWheel";
import {
  closePicker,
  growShift,
  hoursOf,
  minuteRow,
  minuteRows,
  minutesOf,
  openPicker,
  restState,
  shouldAdvance,
  stepField,
  switchMode,
  typeDigits,
  withHours,
  withMinutes,
  type PickerField,
  type PickerMode,
  type PickerState,
} from "../../lib/time/timePicker";

/** A row: the field's 32px, or a station's 40px (T59). */
const FIELD_ROW = 32;
const STATION_ROW = 40;
/** Progress settles within a thousandth (the shell's springs). */
const REST = 0.001;
const SHELL: Record<PickerMode, ShellMode> = { rest: "rest", type: "type", scroll: "open" };
const ARROWS: Record<string, 1 | -1> = { ArrowUp: 1, ArrowDown: -1 };

const props = withDefaults(
  defineProps<{
    modelValue: string | null;
    /** Names the picker for screen readers ("Start time"). */
    label: string;
    /** Minutes the minute wheel and the arrow keys move by (Q3b). */
    step?: number;
    /** Empty allowed: Rest shows "-- : --" (Q3c). */
    nullable?: boolean;
    disabled?: boolean;
    /** `field` (a 32px field), or `station` (the bare digits on a metro station, T59). */
    look?: "field" | "station";
  }>(),
  { step: 1, nullable: false, disabled: false, look: "field" },
);

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const frame = ref<InstanceType<typeof PickerFrame> | null>(null);
const root = computed(() => frame.value?.root ?? null);
const hitEl = ref<HTMLButtonElement | null>(null);
const hoursEl = ref<HTMLInputElement | null>(null);
const minutesEl = ref<HTMLInputElement | null>(null);
const hourWheelEl = ref<HTMLElement | null>(null);
const minuteWheelEl = ref<HTMLElement | null>(null);

const station = props.look === "station";
const row = station ? STATION_ROW : FIELD_ROW;
/** Scroll grows two rows up and two down around the value (Q6). */
const reach = 2 * row;

const state = ref<PickerState>(restState(props.modelValue));
const isOpen = computed(() => state.value.mode !== "rest");
watch(
  () => props.modelValue,
  (v) => {
    if (!isOpen.value) state.value = restState(v);
  },
);

const shell = usePickerShell({ root, hit: hitEl, fields: ["hours", "minutes"] as const, close });

const pad = (n: number) => String(n).padStart(2, "0");
const empty = computed(() => !isOpen.value && props.modelValue == null);
const blank = computed(() => empty.value && props.nullable);
const hh = computed(() => (blank.value ? "--" : pad(hoursOf(state.value.draft))));
const mm = computed(() => (blank.value ? "--" : pad(minutesOf(state.value.draft))));

const hoursText = ref("");
const minutesText = ref("");

function setDraft(minutes: number) {
  state.value = { ...state.value, draft: minutes };
}

function syncTexts() {
  hoursText.value = pad(hoursOf(state.value.draft));
  minutesText.value = pad(minutesOf(state.value.draft));
}

const hourWheel = useTimeWheel(
  24,
  () => hoursOf(state.value.draft),
  (h) => setDraft(withHours(state.value.draft, h)),
  row,
);
const minuteWheel = useTimeWheel(
  minuteRows(props.step),
  () => minuteRow(minutesOf(state.value.draft), props.step),
  (n) => setDraft(withMinutes(state.value.draft, n * props.step)),
  row,
);

const shift = ref(0);
const style = computed(() => ({ ...shell.style.value, "--shift": `${shift.value}px` }));

function measureShift(): number {
  if (!root.value) return 0;
  return growShift(root.value.getBoundingClientRect(), clippingArea(root.value), reach);
}

function focusField(field: PickerField) {
  if (state.value.mode === "type") {
    const input = field === "hours" ? hoursEl.value : minutesEl.value;
    input?.focus();
    input?.select();
    return;
  }
  (field === "hours" ? hourWheelEl.value : minuteWheelEl.value)?.focus();
}

function enter(next: PickerState) {
  state.value = next;
  syncTexts();
  if (next.mode === "scroll") shift.value = measureShift();
  shell.moveTo(SHELL[next.mode]);
  void nextTick(() => focusField(next.field));
}

function open(mode: "scroll" | "type") {
  if (props.disabled) return;
  shell.begin();
  enter(openPicker(props.modelValue, mode));
}

function onModeButton() {
  enter(switchMode(state.value));
}

function close(how: "confirm" | "cancel", refocus: boolean) {
  if (!isOpen.value) return;
  const result = closePicker(state.value, how, props.modelValue);
  state.value = result.state;
  shell.end(refocus);
  if (result.emit !== undefined) emit("update:modelValue", result.emit);
}

function onInput(field: PickerField, e: Event) {
  const input = e.target as HTMLInputElement;
  const typed = typeDigits(input.value, field);
  input.value = typed.text;
  if (field === "hours") {
    hoursText.value = typed.text;
    setDraft(withHours(state.value.draft, typed.value));
  } else {
    minutesText.value = typed.text;
    setDraft(withMinutes(state.value.draft, typed.value));
  }
  if (typed.over) shell.shake(field);
  if (field === "hours" && shouldAdvance(typed.text)) focusField("minutes");
}

function onFieldFocus(field: PickerField, e: FocusEvent) {
  state.value = { ...state.value, field };
  (e.target as HTMLInputElement).select();
}

function onTypeKey(e: KeyboardEvent) {
  const field = state.value.field;
  const dir = ARROWS[e.key];
  if (dir) {
    e.preventDefault();
    setDraft(stepField(state.value.draft, field, dir, props.step));
    syncTexts();
    return;
  }
  if (e.key === "Backspace" && field === "minutes" && minutesText.value === "") {
    e.preventDefault();
    focusField("hours");
  }
}

function onWheelKey(e: KeyboardEvent) {
  const onHours = e.target === hourWheelEl.value;
  if (!onHours && e.target !== minuteWheelEl.value) return;
  const dir = ARROWS[e.key];
  if (dir) {
    e.preventDefault();
    (onHours ? hourWheel : minuteWheel).nudge(dir);
    return;
  }
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
    e.preventDefault();
    const field: PickerField = onHours ? "minutes" : "hours";
    state.value = { ...state.value, field };
    focusField(field);
  }
}

function onKeydown(e: KeyboardEvent) {
  if (!isOpen.value || shell.onKey(e)) return;
  if (state.value.mode === "type") onTypeKey(e);
  else onWheelKey(e);
}

function onEndButton() {
  if (isOpen.value) close("confirm", true);
  else open("scroll");
}

onBeforeUnmount(() => {
  shell.stop();
  hourWheel.stopAnim();
  minuteWheel.stopAnim();
});
</script>

<template>
  <PickerFrame
    ref="frame"
    class="tp"
    :class="{ 'tp--station': station }"
    :label="label"
    :raised="shell.motion.grow > REST"
    :muted="disabled || blank"
    :style="style"
    @keydown="onKeydown"
  >
    <div class="picker__seg picker__seg--num tp__seg--hours">
      <input
        v-if="state.mode === 'type'"
        ref="hoursEl"
        class="picker__num picker__input"
        inputmode="numeric"
        role="spinbutton"
        aria-label="Hours"
        aria-valuemin="0"
        aria-valuemax="23"
        :aria-valuenow="hoursOf(state.draft)"
        :value="hoursText"
        @input="onInput('hours', $event)"
        @focus="onFieldFocus('hours', $event)"
      />
      <span v-else class="picker__num" aria-hidden="true">{{ hh }}</span>
      <div
        v-if="state.mode === 'scroll'"
        ref="hourWheelEl"
        class="tp__wheel"
        tabindex="0"
        role="spinbutton"
        aria-label="Hours"
        aria-valuemin="0"
        aria-valuemax="23"
        :aria-valuenow="hoursOf(state.draft)"
        @pointerdown="hourWheel.onDown"
        @pointermove="hourWheel.onMove"
        @pointerup="hourWheel.onUp"
        @pointercancel="hourWheel.onUp"
        @wheel="hourWheel.onWheel"
      >
        <div class="tp__track" :style="{ transform: `translateY(${hourWheel.shift}px)` }">
          <button
            v-for="slot in hourWheel.slots"
            :key="slot.step"
            type="button"
            tabindex="-1"
            class="tp__wheel-num"
            :class="hourWheel.tone(slot.step)"
            @click="hourWheel.onClick(slot.step)"
          >
            {{ pad(slot.index) }}
          </button>
        </div>
      </div>
    </div>
    <span class="picker__sep tp__colon" aria-hidden="true">:</span>
    <div class="picker__seg picker__seg--num tp__seg--minutes">
      <input
        v-if="state.mode === 'type'"
        ref="minutesEl"
        class="picker__num picker__input"
        inputmode="numeric"
        role="spinbutton"
        aria-label="Minutes"
        aria-valuemin="0"
        aria-valuemax="59"
        :aria-valuenow="minutesOf(state.draft)"
        :value="minutesText"
        @input="onInput('minutes', $event)"
        @focus="onFieldFocus('minutes', $event)"
      />
      <span v-else class="picker__num" aria-hidden="true">{{ mm }}</span>
      <div
        v-if="state.mode === 'scroll'"
        ref="minuteWheelEl"
        class="tp__wheel"
        tabindex="0"
        role="spinbutton"
        aria-label="Minutes"
        aria-valuemin="0"
        aria-valuemax="59"
        :aria-valuenow="minutesOf(state.draft)"
        @pointerdown="minuteWheel.onDown"
        @pointermove="minuteWheel.onMove"
        @pointerup="minuteWheel.onUp"
        @pointercancel="minuteWheel.onUp"
        @wheel="minuteWheel.onWheel"
      >
        <div class="tp__track" :style="{ transform: `translateY(${minuteWheel.shift}px)` }">
          <button
            v-for="slot in minuteWheel.slots"
            :key="slot.step"
            type="button"
            tabindex="-1"
            class="tp__wheel-num"
            :class="minuteWheel.tone(slot.step)"
            @click="minuteWheel.onClick(slot.step)"
          >
            {{ pad(slot.index * step) }}
          </button>
        </div>
      </div>
    </div>
    <span class="picker__fill" />
    <span class="picker__gap" />
    <div class="picker__seg picker__seg--mode">
      <Transition name="picker-pop">
        <button
          v-if="isOpen"
          type="button"
          class="picker__btn icon-btn"
          :aria-label="state.mode === 'scroll' ? 'Type time' : 'Scroll time'"
          :title="state.mode === 'scroll' ? 'Type time' : 'Scroll time'"
          @click="onModeButton"
        >
          <Icon morph :name="state.mode === 'scroll' ? 'type' : 'scroll'" />
        </button>
      </Transition>
    </div>
    <span class="picker__gap" />
    <div v-if="!disabled" class="picker__seg picker__seg--end">
      <button
        type="button"
        class="picker__btn icon-btn"
        :aria-label="isOpen ? 'Confirm time' : 'Edit time'"
        :title="isOpen ? 'Confirm time' : 'Edit time'"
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
      :class="{ 'picker__hit--full': disabled }"
      :disabled="disabled"
      :aria-label="`${label}, ${hh}:${mm}`"
      @click="open('type')"
    />
  </PickerFrame>
</template>

<style scoped>
/* Geometry (Q5, Q6): "09 : 35" at Rest; open, the two number segments share the row
   ((100% - 96px) / 2 each); Scroll grows the box two rows up and down, around its row. A row is
   --picker-row: the field's 32px, a station's 40px (T59). */
.tp {
  --row: var(--picker-row, var(--u-4));
  --reach: calc(var(--row) * 2);
  min-width: 176px;
  --box-top: calc(var(--grow) * (var(--shift) - var(--reach)));
  --box-height: calc(var(--row) + var(--reach) * 2 * var(--grow));
  --row-top: calc(var(--reach) * var(--grow));
}
.tp__seg--hours {
  width: calc(24px + ((100% - 96px) / 2 - 24px) * var(--wide));
  padding-left: calc(8px * (1 - var(--wide)));
}
.tp__seg--minutes {
  width: calc(16px + ((100% - 96px) / 2 - 16px) * var(--wide));
}
.tp__colon {
  width: var(--u-2);
}
/* The row's digits give way to the wheels as the box grows. */
.tp .picker__num {
  opacity: calc(1 - var(--grow));
}
.tp__seg--hours .picker__num {
  transform: translateX(calc(var(--sway) + var(--shake-hours)));
}
.tp__seg--minutes .picker__num {
  transform: translateX(calc(var(--sway) + var(--shake-minutes)));
}
/* Wheels (Scroll): useTimeWheel's rows, cut hard at the box edge (style.md §6 scroller edges). */
.tp__wheel {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(50% - var(--row) * 2.5);
  height: calc(var(--row) * 5);
  overflow: hidden;
  touch-action: none;
  cursor: ns-resize;
  user-select: none;
  opacity: var(--grow);
}
.tp__wheel:focus-visible {
  outline-offset: -2px;
}
.tp__track {
  display: flex;
  flex-direction: column;
}
.tp__wheel-num {
  height: var(--row);
  border: none;
  background: transparent;
  padding: 0;
  font: inherit;
  line-height: var(--row);
  text-align: center;
  cursor: inherit;
  font-variant-numeric: tabular-nums;
}
.tp__wheel-num.on {
  color: var(--color-text);
  font-weight: 700;
  font-size: var(--size-section);
}
.tp__wheel-num.near {
  color: var(--color-text-muted);
  font-size: var(--size-body);
}
.tp__wheel-num.far {
  color: color-mix(in srgb, var(--color-text-muted) 45%, transparent);
  font-size: var(--size-label);
}
/* A station (T59 Q2): the bare digits at 32/40 Bold, 40px rows, no fill; two 40px number segments
   and an 8px colon, so nothing moves sideways as it opens; the pen Grey until open. */
.tp.tp--station {
  --picker-row: calc(var(--u-1) * 5);
  /* Open, the box reaches 8px past the digits' left edge and the row is padded as much, so the
     digits keep their place and don't touch the box's edge. */
  --box-left: calc(var(--u-1) * -1 * var(--grow));
  --row-pad: calc(var(--u-1) * var(--grow));
  /* The numbers, the colon, the mode button, the tick and their gaps fit in 192px (24 units); no
     wider, so the pen sits by the digits. */
  min-width: calc(var(--u-1) * 24);
  width: min-content;
  --picker-fill: transparent;
  font-size: var(--size-page);
  line-height: var(--lh-page);
  font-weight: 700;
}
.tp--station .picker__seg {
  background: transparent;
}
/* Two digits at 32px Bold are about 38px: 40px boxes keep them flush under the station's label. */
.tp--station .tp__seg--hours,
.tp--station .tp__seg--minutes {
  width: calc(var(--u-1) * 5);
  padding-left: 0;
}
/* The digits close up on the colon (developer, T59): the hours at their box's right, the minutes
   at its left, at rest, typing and on the wheels; the colon's box 8px. */
.tp--station .tp__colon {
  width: var(--u-1);
}
.tp--station .tp__seg--hours {
  justify-items: end;
}
.tp--station .tp__seg--minutes {
  justify-items: start;
}
.tp--station .tp__seg--hours .picker__input,
.tp--station .tp__seg--hours .tp__wheel-num {
  text-align: right;
}
.tp--station .tp__seg--minutes .picker__input,
.tp--station .tp__seg--minutes .tp__wheel-num {
  text-align: left;
}
.tp--station .picker__btn {
  color: color-mix(in srgb, var(--color-text) calc(var(--wide) * 100%), var(--color-text-muted));
}
.tp--station .picker__btn:hover,
.tp--station .picker__btn:focus-visible {
  color: var(--color-text);
}
.tp--station .picker__btn::before {
  opacity: var(--wide);
}
.tp--station .tp__wheel-num.on {
  font-size: var(--size-page);
}
.tp--station .tp__wheel-num.near {
  font-size: var(--size-title);
}
.tp--station .tp__wheel-num.far {
  font-size: var(--size-section);
}
</style>

<style scoped src="../../styles/shared/picker.css"></style>

<style scoped src="../../styles/shared/icon-button.css"></style>
