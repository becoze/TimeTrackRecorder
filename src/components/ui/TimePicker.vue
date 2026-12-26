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
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
import Icon from "./Icon.vue";
import PickerFrame from "./PickerFrame.vue";
import { clippingArea, usePickerShell, type ShellMode } from "../../composables/usePickerShell";
import { useTimeWheel } from "../../composables/useTimeWheel";
import {
  closePicker,
  FIELD_MAX,
  DURATION_HOURS,
  durationValue,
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
const FIELDS: readonly PickerField[] = ["hours", "minutes"];
/** Progress settles within a thousandth (the shell's springs). */
const REST = 0.001;
const SHELL: Record<PickerMode, ShellMode> = { rest: "rest", type: "type", scroll: "open" };
const ARROWS: Record<string, 1 | -1> = { ArrowUp: 1, ArrowDown: -1 };

defineOptions({ inheritAttrs: false });
const props = withDefaults(
  defineProps<{
    modelValue: string | null;
    /** Names the picker for screen readers ("Start time"). */
    label: string;
    /** Minutes the minute wheel and the arrow keys move by (Q3b). */
    step?: number;
    /** Empty allowed: Rest shows "-- : --" (Q3c). */
    nullable?: boolean;
    /** Elapsed values arrive and leave as whole minutes. Clock values stay HH:MM. */
    elapsed?: boolean;
    allowZero?: boolean;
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
const inputs: Partial<Record<PickerField, HTMLInputElement | null>> = {};
const wheelEls: Partial<Record<PickerField, HTMLElement | null>> = {};

const station = props.look === "station";
const row = station ? STATION_ROW : FIELD_ROW;
/** Scroll grows two rows up and two down around the value (Q6). */
const reach = 2 * row;

function resting(value: string | null) {
  return props.elapsed ? { ...restState(null), draft: Number(value) } : restState(value);
}
const state = ref<PickerState>(resting(props.modelValue));
const invalid = ref(false);
const max = props.elapsed ? { ...FIELD_MAX, hours: DURATION_HOURS } : FIELD_MAX;
const isOpen = computed(() => state.value.mode !== "rest");
watch(
  () => props.modelValue,
  (v) => {
    if (!isOpen.value) state.value = resting(v);
  },
);

const shell = usePickerShell({ root, hit: hitEl, fields: FIELDS, close });

const pad = (n: number) => String(n).padStart(2, "0");
const empty = computed(() => !isOpen.value && props.modelValue == null);
const blank = computed(() => empty.value && props.nullable);
const texts = reactive({ hours: "", minutes: "" });

function restText(field: PickerField): string {
  return blank.value ? "--" : pad(parts[field].read(state.value.draft));
}

function setDraft(minutes: number) {
  state.value = { ...state.value, draft: minutes };
}

function syncTexts() {
  for (const field of FIELDS) texts[field] = pad(parts[field].read(state.value.draft));
}

const parts = {
  hours: {
    label: "Hours",
    read: hoursOf,
    write: withHours,
    wheel: useTimeWheel(
      max.hours + 1,
      () => hoursOf(state.value.draft),
      (h) => setDraft(withHours(state.value.draft, h)),
      row, props.elapsed,
    ),
  },
  minutes: {
    label: "Minutes",
    read: minutesOf,
    write: withMinutes,
    wheel: useTimeWheel(
      minuteRows(props.step),
      () => minuteRow(minutesOf(state.value.draft), props.step),
      (n) => setDraft(withMinutes(state.value.draft, n * props.step)),
      row,
    ),
  },
};

const shift = ref(0);
const style = computed(() => ({ ...shell.style.value, "--shift": `${shift.value}px` }));

function measureShift(): number {
  if (!root.value) return 0;
  return growShift(root.value.getBoundingClientRect(), clippingArea(root.value), reach);
}

function focusField(field: PickerField) {
  if (state.value.mode === "type") {
    const input = inputs[field];
    input?.focus();
    input?.select();
    return;
  }
  wheelEls[field]?.focus();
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
  invalid.value = false;
  enter(props.elapsed ? { ...resting(props.modelValue), mode } : openPicker(props.modelValue, mode));
}

function onModeButton() {
  enter(switchMode(state.value));
}

function close(how: "confirm" | "cancel", refocus: boolean) {
  if (!isOpen.value) return;
  if (props.elapsed) {
    const value = durationValue(state.value.draft, props.allowZero);
    const empty = props.nullable && props.modelValue == null && state.value.draft === 0;
    invalid.value = how === "confirm" && !empty && (value == null || Number(texts.minutes) > 59 || Number(texts.hours) > max.hours);
    state.value = resting(props.modelValue);
    shell.end(refocus);
    if (how === "confirm" && !invalid.value && value != null && String(value) !== props.modelValue) {
      emit("update:modelValue", String(value));
    }
    return;
  }
  const result = closePicker(state.value, how, props.modelValue);
  state.value = result.state;
  shell.end(refocus);
  if (result.emit !== undefined) emit("update:modelValue", result.emit);
}

function onInput(field: PickerField, e: Event) {
  const input = e.target as HTMLInputElement;
  const typed = typeDigits(input.value, field, props.elapsed);
  input.value = typed.text;
  texts[field] = typed.text;
  setDraft(parts[field].write(state.value.draft, Math.min(typed.value, max[field])));
  if (typed.over) shell.shake(field);
  if (field === "hours" && shouldAdvance(typed.text, props.elapsed)) focusField("minutes");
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
    setDraft(stepField(state.value.draft, field, dir, props.step, props.elapsed));
    syncTexts();
    return;
  }
  if (e.key === "Backspace" && field === "minutes" && texts.minutes === "") {
    e.preventDefault();
    focusField("hours");
  }
}

function onWheelKey(e: KeyboardEvent) {
  const onHours = e.target === wheelEls.hours;
  if (!onHours && e.target !== wheelEls.minutes) return;
  const dir = ARROWS[e.key];
  if (dir) {
    e.preventDefault();
    parts[onHours ? "hours" : "minutes"].wheel.nudge(dir);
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
  for (const field of FIELDS) parts[field].wheel.stopAnim();
});
</script>

<template>
  <PickerFrame
    ref="frame"
    class="tp"
    v-bind="$attrs"
    :class="{ 'tp--station': station, 'tp--duration': elapsed }"
    :label="label"
    :raised="shell.motion.grow > REST"
    :muted="disabled || blank"
    :style="style"
    @keydown="onKeydown"
  >
    <template v-for="(part, field) in parts" :key="field">
      <span v-if="field === 'minutes'" class="picker__sep tp__colon" aria-hidden="true">{{ elapsed ? 'h' : ':' }}</span>
      <div class="picker__seg picker__seg--num" :class="`tp__seg--${field}`">
        <input
          v-if="state.mode === 'type'"
          :ref="(el) => (inputs[field] = el as HTMLInputElement | null)"
          class="picker__num picker__input"
          inputmode="numeric"
          role="spinbutton"
          :aria-label="part.label"
          aria-valuemin="0"
          :aria-valuemax="max[field]"
          :aria-valuenow="part.read(state.draft)"
          :value="texts[field]"
          @input="onInput(field, $event)"
          @focus="onFieldFocus(field, $event)"
        />
        <span v-else class="picker__num" aria-hidden="true">{{ restText(field) }}</span>
        <div
          v-if="state.mode === 'scroll'"
          :ref="(el) => (wheelEls[field] = el as HTMLElement | null)"
          class="tp__wheel"
          tabindex="0"
          role="spinbutton"
          :aria-label="part.label"
          aria-valuemin="0"
          :aria-valuemax="max[field]"
          :aria-valuenow="part.read(state.draft)"
          @pointerdown="part.wheel.onDown"
          @pointermove="part.wheel.onMove"
          @pointerup="part.wheel.onUp"
          @pointercancel="part.wheel.onUp"
          @wheel="part.wheel.onWheel"
        >
          <div class="tp__track" :style="{ transform: `translateY(${part.wheel.shift}px)` }">
            <button
              v-for="slot in part.wheel.slots"
              :key="slot.step"
              :disabled="slot.index < 0"
              :style="slot.index < 0 ? { visibility: 'hidden' } : undefined"
              type="button"
              tabindex="-1"
              class="tp__wheel-num"
              :class="part.wheel.tone(slot.step)"
              @click="part.wheel.onClick(slot.step)"
            >
              {{ pad(field === "hours" ? slot.index : slot.index * step) }}
            </button>
          </div>
        </div>
      </div>
    </template>
    <span v-if="elapsed" class="picker__sep tp__colon" aria-hidden="true">m</span>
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
      :aria-label="elapsed ? label + (blank ? ', unset' : ', ' + state.draft + ' minutes') : `${label}, ${restText('hours')}:${restText('minutes')}`"
      @click="open('type')"
    />
  </PickerFrame>
  <p v-if="invalid" class="error-line" role="alert">Enter {{ allowZero ? "0 minutes" : "1 minute" }} to 168 hours. Minutes must be below 60.</p>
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
.tp--duration .tp__seg--hours { width: calc(32px + ((100% - 112px) / 2 - 32px) * var(--wide)); }
.tp--duration .tp__seg--minutes { width: calc(16px + ((100% - 112px) / 2 - 16px) * var(--wide)); }
.tp--duration .tp__colon { width: var(--u-2); font-size: var(--size-body); color: var(--color-text-muted); }
.tp--duration.tp--station { width: 100%; max-width: calc(28 * var(--unit)); min-width: 0; font-size: var(--size-title); }
.tp--duration.tp--station .tp__seg--hours { width: calc(6 * var(--unit)); }
.tp--duration.tp--station .tp__seg--minutes { width: var(--u-4); }
.tp--duration.tp--station .tp__wheel-num.on { font-size: var(--size-title); }
</style>

<style scoped src="../../styles/shared/picker.css"></style>

<style scoped src="../../styles/shared/icon-button.css"></style>
