<script setup lang="ts">
// The time picker (V3.4 T52; Inputs, beside TagPicker and SegmentControl): HH:MM after rare-ui's
// duration picker, in the app's look. Rest shows the value; the pen opens Scroll (the field grows
// into two wheels around its row), a click on the digits opens Type (the segments part). Both edit
// a draft that reaches the caller once, on confirm: the tick, Enter, or a click or Tab outside; Esc
// cancels. Rules: lib/time/timePicker.ts; motion: lib/motion/timePickerMotion.ts.
import { computed, nextTick, onBeforeUnmount, reactive, ref, watch } from "vue";
import Icon from "./Icon.vue";
import { useTimeWheel } from "../../composables/useTimeWheel";
import {
  SHAKE_PX,
  swayFor,
  timePickerMotionCssVars,
  timePickerSprings,
} from "../../lib/motion/timePickerMotion";
import { prefersReducedMotion, runSpringFrameLoop, SpringValue } from "../../lib/timeline/spring";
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

/** Scroll grows two 32px rows up and two down around the value (Q6). */
const REACH = 64;
/** Progress springs (0–1) settle within a thousandth. */
const REST = 0.001;
/** Per mode: widened (Scroll, Type), parted (Type), grown into wheels (Scroll). */
const TARGETS: Record<PickerMode, [number, number, number]> = {
  rest: [0, 0, 0],
  type: [1, 1, 0],
  scroll: [1, 0, 1],
};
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
  }>(),
  { step: 1, nullable: false, disabled: false },
);

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const root = ref<HTMLElement | null>(null);
const hitEl = ref<HTMLButtonElement | null>(null);
const hoursEl = ref<HTMLInputElement | null>(null);
const minutesEl = ref<HTMLInputElement | null>(null);
const hourWheelEl = ref<HTMLElement | null>(null);
const minuteWheelEl = ref<HTMLElement | null>(null);

const state = ref<PickerState>(restState(props.modelValue));
const isOpen = computed(() => state.value.mode !== "rest");
watch(
  () => props.modelValue,
  (v) => {
    if (!isOpen.value) state.value = restState(v);
  },
);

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
);
const minuteWheel = useTimeWheel(
  minuteRows(props.step),
  () => minuteRow(minutesOf(state.value.draft), props.step),
  (row) => setDraft(withMinutes(state.value.draft, row * props.step)),
);

// Motion (Q7): one frame loop drives every spring; CSS reads them as custom properties.
const springs = {
  wide: new SpringValue(0, timePickerSprings.split, REST),
  split: new SpringValue(0, timePickerSprings.split, REST),
  grow: new SpringValue(0, timePickerSprings.grow, REST),
  sway: new SpringValue(0, timePickerSprings.sway, REST),
  shakeHours: new SpringValue(0, timePickerSprings.shake, REST),
  shakeMinutes: new SpringValue(0, timePickerSprings.shake, REST),
};
type SpringKey = keyof typeof springs;
const motion = reactive<Record<SpringKey, number>>({
  wide: 0,
  split: 0,
  grow: 0,
  sway: 0,
  shakeHours: 0,
  shakeMinutes: 0,
});
const shift = ref(0);
const still = ref(prefersReducedMotion());
const motionVars = timePickerMotionCssVars();
let stopLoop: (() => void) | null = null;

function writeMotion() {
  springs.sway.setTarget(swayFor(springs.split.velocity));
  for (const key of Object.keys(springs) as SpringKey[]) motion[key] = springs[key].value;
}

function animate() {
  stopLoop?.();
  stopLoop = null;
  if (!still.value) {
    stopLoop = runSpringFrameLoop(Object.values(springs), writeMotion);
    return;
  }
  for (const s of Object.values(springs)) s.jump(s.target);
  springs.sway.jump(0);
  writeMotion();
}

function moveTo(mode: PickerMode) {
  const [wide, split, grow] = TARGETS[mode];
  springs.wide.setTarget(wide);
  springs.split.setTarget(split);
  springs.grow.setTarget(grow);
  animate();
}

function shake(field: PickerField) {
  if (still.value) return;
  const s = field === "hours" ? springs.shakeHours : springs.shakeMinutes;
  s.jump(SHAKE_PX);
  s.setTarget(0);
  animate();
}

const style = computed(() => ({
  ...motionVars,
  ...(still.value ? { "--icon-morph-ms": "0ms", "--tp-pop-ms": "0ms" } : {}),
  "--wide": String(motion.wide),
  "--split": String(motion.split),
  "--grow": String(motion.grow),
  "--shift": `${shift.value}px`,
  "--sway": `${motion.sway}px`,
  "--shake-h": `${motion.shakeHours}px`,
  "--shake-m": `${motion.shakeMinutes}px`,
}));

/** The nearest box that clips this one (a scrolling pane), else the window (A1). */
function visibleArea(el: HTMLElement): { top: number; bottom: number } {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === "auto" || o === "scroll" || o === "hidden") return p.getBoundingClientRect();
  }
  return { top: 0, bottom: window.innerHeight };
}

function measureShift(): number {
  if (!root.value) return 0;
  return growShift(root.value.getBoundingClientRect(), visibleArea(root.value), REACH);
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
  moveTo(next.mode);
  void nextTick(() => focusField(next.field));
}

function open(mode: "scroll" | "type") {
  if (props.disabled) return;
  still.value = prefersReducedMotion();
  listen(true);
  enter(openPicker(props.modelValue, mode));
}

function onModeButton() {
  enter(switchMode(state.value));
}

function close(how: "confirm" | "cancel", refocus: boolean) {
  if (!isOpen.value) return;
  const result = closePicker(state.value, how, props.modelValue);
  state.value = result.state;
  listen(false);
  moveTo("rest");
  if (result.emit !== undefined) emit("update:modelValue", result.emit);
  if (refocus) void nextTick(() => hitEl.value?.focus());
}

// A click or Tab landing outside confirms (Q2b, Q4); one picker is open at a time that way.
function onDocPointer(e: PointerEvent) {
  if (!root.value?.contains(e.target as Node)) close("confirm", false);
}

function onDocFocus(e: FocusEvent) {
  if (!root.value?.contains(e.target as Node)) close("confirm", false);
}

function listen(on: boolean) {
  if (on) {
    document.addEventListener("pointerdown", onDocPointer, true);
    document.addEventListener("focusin", onDocFocus, true);
    return;
  }
  document.removeEventListener("pointerdown", onDocPointer, true);
  document.removeEventListener("focusin", onDocFocus, true);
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
  if (typed.over) shake(field);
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
  if (!isOpen.value) return;
  if (e.key === "Escape") {
    e.preventDefault();
    e.stopPropagation();
    close("cancel", true);
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    close("confirm", true);
    return;
  }
  if (state.value.mode === "type") onTypeKey(e);
  else onWheelKey(e);
}

function onEndButton() {
  if (isOpen.value) close("confirm", true);
  else open("scroll");
}

onBeforeUnmount(() => {
  stopLoop?.();
  listen(false);
  hourWheel.stopAnim();
  minuteWheel.stopAnim();
});
</script>

<template>
  <div
    ref="root"
    class="tp"
    :class="{
      'tp--open': isOpen,
      'tp--raised': motion.grow > REST,
      'tp--muted': disabled || blank,
    }"
    role="group"
    :aria-label="label"
    :style="style"
    @keydown="onKeydown"
  >
    <div class="tp__box">
      <div class="tp__row">
        <span class="tp__backdrop" aria-hidden="true" />
        <div class="tp__seg tp__seg--num tp__seg--hours">
          <input
            v-if="state.mode === 'type'"
            ref="hoursEl"
            class="tp__num tp__input"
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
          <span v-else class="tp__num" aria-hidden="true">{{ hh }}</span>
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
        <span class="tp__colon" aria-hidden="true">:</span>
        <div class="tp__seg tp__seg--num tp__seg--minutes">
          <input
            v-if="state.mode === 'type'"
            ref="minutesEl"
            class="tp__num tp__input"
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
          <span v-else class="tp__num" aria-hidden="true">{{ mm }}</span>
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
        <span class="tp__fill" />
        <span class="tp__gap" />
        <div class="tp__seg tp__seg--mode">
          <Transition name="tp-pop">
            <button
              v-if="isOpen"
              type="button"
              class="tp__btn icon-btn"
              :aria-label="state.mode === 'scroll' ? 'Type time' : 'Scroll time'"
              :title="state.mode === 'scroll' ? 'Type time' : 'Scroll time'"
              @click="onModeButton"
            >
              <Icon morph :name="state.mode === 'scroll' ? 'type' : 'scroll'" />
            </button>
          </Transition>
        </div>
        <span class="tp__gap" />
        <div v-if="!disabled" class="tp__seg tp__seg--end">
          <button
            type="button"
            class="tp__btn icon-btn"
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
          class="tp__hit"
          :class="{ 'tp__hit--full': disabled }"
          :disabled="disabled"
          :aria-label="`${label}, ${hh}:${mm}`"
          @click="open('type')"
        />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* Geometry (Q5): Rest is one field, "09 : 35" at the left and the pen at the right. Opening widens
   the number segments to share the row ((100% - 96px) / 2 each) and brings in the mode button;
   Type parts the segments, Scroll grows the box 64px up and down into wheels. --wide, --split and
   --grow run 0–1 on springs, so every width here is a blend between the two layouts. */
.tp {
  position: relative;
  height: var(--u-4);
  min-width: 176px;
  font-size: var(--size-body);
  color: var(--color-text);
}
.tp__box {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(var(--grow) * (var(--shift) - 64px));
  height: calc(32px + 128px * var(--grow));
  overflow: hidden;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  /* The floating surface while grown (style.md §6): Paper with a 1px Line edge, no blur. */
  background: color-mix(in srgb, var(--color-surface) calc(var(--grow) * 100%), transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-border) calc(var(--grow) * 100%), transparent);
}
.tp--raised .tp__box {
  z-index: 12;
}
.tp__row {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(64px * var(--grow));
  height: var(--u-4);
  display: flex;
  align-items: center;
}
/* One field behind the segments: opaque at Rest, so they read as one; it fades as they part. */
.tp__backdrop {
  position: absolute;
  inset: 0;
  background: var(--color-bg);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  opacity: calc((1 - var(--split)) * (1 - var(--grow)));
}
.tp__seg {
  position: relative;
  flex: none;
  height: var(--u-4);
  display: grid;
  place-items: center;
  box-sizing: border-box;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: var(--color-bg);
}
.tp__seg--num {
  background: color-mix(in srgb, var(--color-bg) calc((1 - var(--grow)) * 100%), transparent);
}
.tp__seg--hours {
  width: calc(24px + ((100% - 96px) / 2 - 24px) * var(--wide));
  padding-left: calc(8px * (1 - var(--wide)));
}
.tp__seg--minutes {
  width: calc(16px + ((100% - 96px) / 2 - 16px) * var(--wide));
}
.tp__seg--mode {
  width: calc(32px * var(--wide));
  overflow: hidden;
}
.tp__seg--end {
  width: var(--u-4);
}
.tp__colon {
  position: relative;
  flex: none;
  width: var(--u-2);
  text-align: center;
  opacity: calc(1 - var(--grow) * 0.5);
}
.tp__fill {
  flex: 1 1 0;
  min-width: 0;
}
.tp__gap {
  flex: none;
  width: calc(8px * var(--wide));
}
.tp__num {
  font-variant-numeric: tabular-nums;
  white-space: nowrap; /* "--" may not break in the narrow Rest segment */
  transform: translateX(var(--sway));
  opacity: calc(1 - var(--grow));
}
.tp__seg--hours .tp__num {
  transform: translateX(calc(var(--sway) + var(--shake-h)));
}
.tp__seg--minutes .tp__num {
  transform: translateX(calc(var(--sway) + var(--shake-m)));
}
.tp--muted .tp__num {
  color: var(--color-text-muted);
}
.tp__input {
  width: 100%;
  height: 100%;
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: center;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  outline-offset: -2px;
}
/* The look is the shared icon button (styles/shared/icon-button.css); 24 at Rest, 32 when open. */
.tp__btn {
  width: calc(24px + 8px * var(--wide));
  height: calc(24px + 8px * var(--wide));
}
.tp__btn:focus-visible,
.tp__hit:focus-visible,
.tp__wheel:focus-visible {
  outline-offset: -2px;
}
/* Rest: the digits are one button (Q2b, Q9a) over the field, all but the pen. */
.tp__hit {
  position: absolute;
  inset: 0 var(--u-4) 0 0;
  border: 0;
  padding: 0;
  background: transparent;
  cursor: text;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.tp__hit--full {
  right: 0;
  cursor: default;
}
/* Wheels (Scroll): useTimeWheel's rows, cut hard at the box edge (style.md §6 scroller edges). */
.tp__wheel {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(50% - 80px);
  height: 160px;
  overflow: hidden;
  touch-action: none;
  cursor: ns-resize;
  user-select: none;
  opacity: var(--grow);
}
.tp__track {
  display: flex;
  flex-direction: column;
}
.tp__wheel-num {
  height: var(--u-4);
  border: none;
  background: transparent;
  padding: 0;
  font: inherit;
  line-height: var(--u-4);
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
/* The mode button pops in and out (M2), as the toast's glyph does. */
.tp-pop-enter-active {
  animation: tp-pop var(--tp-pop-ms) var(--tp-pop-ease);
}
.tp-pop-leave-active {
  animation: tp-pop var(--tp-pop-ms) var(--tp-pop-ease) reverse;
}
@keyframes tp-pop {
  from {
    transform: scale(var(--tp-pop-from));
    opacity: 0;
  }
  to {
    transform: scale(1);
    opacity: 1;
  }
}
</style>

<style scoped src="../../styles/shared/icon-button.css"></style>
