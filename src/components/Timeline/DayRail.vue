<script setup lang="ts" generic="V">
// One day rail for Home and the group sandbox (V3.3 T42): the 7-slot track, fractional slide,
// wheel / drag into day-pick, release coast, recenter, focus callout and mount load-in. A rail
// differs only by its options: its camera, slots, callout and labels; Home layers its calendar
// on top through the `overlay` slot.
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import {
  COAST_RATE_PAGE,
  DAY_PICK_DWELL_MS,
  VelocityTracker,
  createRailRecenter,
  createReleaseCoast,
  isWheelNotch,
  wheelDeltaPixels,
} from "../../lib/timeline/inertialCoast";
import { prefersReducedMotion } from "../../lib/timeline/spring";
import { railLoadIn, railLoadInCssVars } from "../../lib/motion/railLoadIn";
import { DAY_VIEWPORTS_AT_100 } from "../../lib/timeline/timeMath";
import { elapsedRailFraction, RAIL_RADIUS, type RailCamera, type RailSlot } from "../../lib/timeline/railSlots";

const SLOT_COUNT = RAIL_RADIUS * 2 + 1;
/** Pixels of wheel delta ≈ one day of browse progress (T09 seamless). */
const WHEEL_PX_PER_DAY = 48;
/** Days per ms. A fast flick coasts about a week, then the tail dies. */
const RAIL_SPEED_CAP = 0.015;
const RAIL_STOP_SPEED = 0.00004;

const props = withDefaults(
  defineProps<{
    camera: RailCamera<V>;
    slots: RailSlot<V>[];
    /** Home's local time, in days from the focused date. The group rail has no clock. */
    timeOffset?: number;
    /** The group rail's fixed callout. Home's month and weekday travel with their date. */
    callout?: string;
    label: string;
    currentAria: "date" | "true";
    isFocus: (value: V) => boolean;
    jumpTo: (value: V) => void;
    /** True while something else owns the screen (Home's calendar): wheel and drag wait. */
    blocked?: () => boolean;
    classes?: Record<string, boolean>;
  }>(),
  { blocked: () => false, classes: () => ({}) },
);

const emit = defineEmits<{
  /** A rail gesture or click took over (Home closes its calendar). */
  engage: [];
  "open-calendar": [event: MouseEvent];
}>();

const railEl = ref<HTMLElement | null>(null);
/** T12: mount-only load-in. */
const loadInArmed = ref(false);
const loadInPlay = ref(false);
let loadInTimer: ReturnType<typeof setTimeout> | null = null;
const railMotionVars = railLoadInCssVars();
const dragging = ref(false);
let dragPointerId: number | null = null;
let dragMoved = false;
const railVelocity = new VelocityTracker();
let lastWheelAt = 0;
let suppressDayClick = false;

/** Fractional offset for track slide (−0.5…0.5) while seamless browsing. */
const railCenter = ref(0);
const railCentering = ref(false);
const railRecenter = createRailRecenter((value, active) => {
  railCenter.value = value;
  railCentering.value = active;
});

const picking = computed(() => props.camera.dayPickActive.value);
const { effectiveReduce } = useReduceMotion();
const wheelPicking = ref(false);
const dated = computed(() => props.timeOffset != null);
const todayOffset = computed(() => Math.floor(props.timeOffset ?? 0));

function liveRailFrac(): number {
  const p = props.camera.dayBrowseProgress.value;
  return p - Math.round(p);
}

const railFrac = computed(() => {
  const travel = props.camera.railSlide?.value;
  if (travel) return travel;
  if (railCentering.value) return railCenter.value;
  if (!picking.value) return 0;
  return liveRailFrac();
});

// A wheel step moves the track through the same fixed ring as a click, including its last fraction.
const slide = computed(() => wheelPicking.value ? railFrac.value : props.camera.railSlide?.value ?? 0);

const railTrackStyle = computed(() => ({
  transform: `translate3d(0, calc(${railFrac.value} * -100% / ${SLOT_COUNT}), 0)`,
}));

const elapsed = computed(() => elapsedRailFraction(props.timeOffset ?? 0, railFrac.value));

const railRootStyle = computed(() => ({
  "--day-rail-slot-count": SLOT_COUNT,
  ...railMotionVars,
}));

function distClass(offset: number): string {
  const a = Math.abs(offset);
  if (a === 0) return "is-focus";
  if (a === 1) return "is-near";
  if (a === 2) return "is-mid";
  return "is-far";
}

function measureFocusSlotHeight(): number {
  const root = railEl.value;
  const focus = root?.querySelector(".day-rail__slot.is-focus") as HTMLElement | null;
  if (focus && focus.clientHeight > 0) return dated.value ? focus.getBoundingClientRect().height : focus.clientHeight;
  return (root?.clientHeight ?? props.camera.viewportHeight.value) / (dated.value ? SLOT_COUNT + 1 : SLOT_COUNT);
}

function targetDayPickZoom(): number {
  const slotH = measureFocusSlotHeight();
  const vh = Math.max(1, props.camera.viewportHeight.value);
  return (slotH / (vh * DAY_VIEWPORTS_AT_100)) * 100;
}

const pickCoast = createReleaseCoast({
  rate: COAST_RATE_PAGE,
  stopSpeed: RAIL_STOP_SPEED,
  speedCap: RAIL_SPEED_CAP,
  dwellMs: DAY_PICK_DWELL_MS,
  applyDelta: (delta) => {
    const before = props.camera.dayBrowseProgress.value;
    props.camera.nudgeDayBrowse(delta);
    return Math.abs(props.camera.dayBrowseProgress.value - before) > 1e-8;
  },
  onCommit: () => {
    if (dragging.value || !picking.value) return;
    props.camera.exitDayPickAtCentreHour();
    railRecenter.begin(liveRailFrac(), prefersReducedMotion());
  },
  reducedMotion: prefersReducedMotion,
});

function cancelPickCoast() {
  pickCoast.cancel();
  railVelocity.clear();
  railRecenter.cancel();
}

function engageDayPick() {
  emit("engage");
  if (!picking.value) props.camera.syncDayBrowseFromFocus();
  props.camera.enterDayPick(targetDayPickZoom());
}

function ignoreClick(clicks: number) {
  // Pointer capture can leave a drag without a trailing click. Keyboard activation still works.
  const trailing = suppressDayClick && clicks > 0;
  suppressDayClick = false;
  return trailing || props.blocked();
}

function onMonthClick(event: MouseEvent) {
  if (!ignoreClick(event.detail)) emit("open-calendar", event);
}

function onSelect(value: V, clicks = 0) {
  if (ignoreClick(clicks)) return;
  cancelPickCoast();
  emit("engage");
  if (picking.value) {
    props.camera.settleDayBrowse(() => props.camera.exitDayPick(value));
    return;
  }
  if (props.isFocus(value)) return;
  props.jumpTo(value);
}

function onDateKey(event: KeyboardEvent) {
  if (!dated.value || props.blocked() || picking.value || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
  const direction = event.key === "ArrowUp" ? -1 : 1;
  const day = props.slots.find((slot) => slot.offset === direction)?.value;
  if (day == null) return;
  event.preventDefault();
  onSelect(day);
  void nextTick(() => railEl.value?.querySelector<HTMLButtonElement>(".day-rail__day[aria-current]")?.focus({ preventScroll: true }));
}

function onWheel(e: WheelEvent) {
  if (props.blocked()) return;
  e.preventDefault();
  e.stopPropagation();
  if (!e.deltaY) return;
  railRecenter.cancel();
  engageDayPick();
  wheelPicking.value = dated.value && isWheelNotch(e, WHEEL_PX_PER_DAY);
  if (wheelPicking.value) {
    // Keep the existing zoom-back wait. Adding fling velocity here would move past the requested date.
    railVelocity.clear();
    lastWheelAt = 0;
    props.camera.nudgeDayBrowse(wheelDeltaPixels(e, WHEEL_PX_PER_DAY) / WHEEL_PX_PER_DAY, "slide");
    pickCoast.fling(0);
    return;
  }
  const now = performance.now();
  props.camera.nudgeDayBrowse(e.deltaY / WHEEL_PX_PER_DAY);
  railVelocity.note(props.camera.dayBrowseProgress.value, now);
  const gap = lastWheelAt === 0 ? 81 : now - lastWheelAt;
  lastWheelAt = now;
  pickCoast.fling(gap > 80 ? 0 : railVelocity.velocity(now));
}

/**
 * A press is not yet a drag: no pointer capture, so a plain click still reaches the day button
 * (capturing on press sent the click to the rail — T42, D8).
 */
function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || props.blocked()) return;
  dragging.value = true;
  dragMoved = false;
  suppressDayClick = false;
  dragPointerId = e.pointerId;
  cancelPickCoast();
  // Hold the visible date under the pointer while this press becomes a click or a drag.
  if (wheelPicking.value && picking.value) props.camera.nudgeDayBrowse(0);
  lastWheelAt = 0;
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value || e.pointerId !== dragPointerId) return;
  if (Math.abs(e.movementY) < 1) return;
  if (!dragMoved) {
    dragMoved = true;
    wheelPicking.value = false;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    engageDayPick();
  }
  const slotH = measureFocusSlotHeight();
  if (slotH <= 0) return;
  // Drag down → earlier days (negative progress).
  props.camera.nudgeDayBrowse(-e.movementY / slotH);
  railVelocity.note(props.camera.dayBrowseProgress.value);
}

function onPointerUp(e: PointerEvent) {
  if (e.pointerId !== dragPointerId) return;
  dragging.value = false;
  dragPointerId = null;
  try {
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  } catch {
    /* not captured (a click) or already released */
  }
  if (dragMoved) {
    suppressDayClick = true;
    pickCoast.fling(railVelocity.velocity());
  } else if (picking.value) {
    pickCoast.fling(0);
  }
  dragMoved = false;
  railVelocity.clear();
}

/** A press that left the rail before it became a drag ends there (nothing captured it). */
function onPointerLeave(e: PointerEvent) {
  if (!dragging.value || dragMoved || e.pointerId !== dragPointerId) return;
  dragging.value = false;
  dragPointerId = null;
}

onMounted(() => {
  if (prefersReducedMotion()) return;
  loadInArmed.value = true;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      loadInPlay.value = true;
    });
  });
  loadInTimer = setTimeout(() => {
    loadInArmed.value = false;
    loadInPlay.value = false;
    loadInTimer = null;
  }, railLoadIn.cleanupMs);
});

onUnmounted(() => {
  pickCoast.dispose();
  railRecenter.dispose();
  if (loadInTimer) {
    clearTimeout(loadInTimer);
    loadInTimer = null;
  }
});

defineExpose({ railEl, cancelPickCoast });
</script>

<template>
  <nav
    ref="railEl"
    class="day-rail"
    data-grid="slot"
    :class="[
      {
        'is-dragging': dragging,
        'is-picking': picking,
        'is-sliding': slide !== 0,
        'day-rail--instant': dated && effectiveReduce,
        'day-rail--dates': dated,
        'day-rail--load-in': loadInArmed,
        'day-rail--load-in-play': loadInPlay,
      },
      classes,
    ]"
    :style="railRootStyle"
    role="navigation"
    :aria-label="label"
    @wheel="onWheel"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
    @pointerleave="onPointerLeave"
  >
    <div class="day-rail__body">
      <div class="day-rail__clip">
        <div v-if="dated" class="day-rail__line" aria-hidden="true">
          <div class="day-rail__elapsed" :style="{ height: elapsed * 100 + '%' }" />
        </div>
        <span v-if="slide" class="day-rail__station day-rail__ring" aria-hidden="true"></span>
        <div class="day-rail__track" :style="railTrackStyle">
          <div
            v-for="slot in slots"
            :key="slot.key"
            class="day-rail__slot"
            :class="[distClass(slot.offset), {
              'is-today': dated && slot.offset === todayOffset,
              'is-future': dated && slot.offset > todayOffset,
              'is-extra': Math.abs(slot.offset) > RAIL_RADIUS,
            }]"
            :style="{
              '--rail-slot-i': slot.offset + RAIL_RADIUS,
              '--distance': slide ? Math.abs(slot.offset - slide) : undefined,
            }"
          >
            <button
              v-if="slot.value != null"
              type="button"
              class="day-rail__day"
              :aria-current="slot.offset === 0 ? currentAria : undefined"
              :tabindex="Math.abs(slot.offset) > RAIL_RADIUS ? -1 : undefined"
              :aria-label="slot.aria"
              :title="dated ? slot.aria : undefined"
              @click.stop="onSelect(slot.value, $event.detail)"
              @keydown="onDateKey"
            >
              <!-- Only the digits set the height. The labels leave noon at the slot centre. -->
              <span class="day-rail__num-wrap">
                <span v-if="slide && slot.stamp" class="day-rail__stamp-label" aria-hidden="true">{{ slot.stamp }}</span>
                <span class="day-rail__num">{{ slot.label }}</span>
                <span v-if="slot.sub" class="day-rail__month">{{ slot.sub }}</span>
                <span v-if="!dated" class="day-rail__stamp-bar" aria-hidden="true"></span>
                <span v-else-if="slide || slot.offset === 0" class="day-rail__callout" aria-hidden="true">{{ slot.weekday }}</span>
              </span>
              <span v-if="dated" class="day-rail__station" aria-hidden="true"></span>
            </button>
            <!-- The settled month is its own control. Travel labels never intercept a day click. -->
            <button
              v-if="slot.stamp && slot.offset === 0 && !slide"
              type="button"
              class="day-rail__stamp-label"
              aria-haspopup="dialog"
              :aria-label="`Open calendar, ${slot.aria}`"
              @click.stop="onMonthClick"
              @keydown="onDateKey"
            >{{ slot.stamp }}</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Full-rail mid = canvas noon. -->
    <div v-if="!dated" class="day-rail__centre" aria-hidden="true">
      <div class="day-callout day-rail__callout">{{ callout }}</div>
    </div>

    <slot name="overlay" />
  </nav>
</template>

<style src="../../styles/shared/day-callout.css"></style>

<style scoped>
/* The rail's slot is 96px; 88 show, the 8px gap after it is the split pane's gutter (T25 Q1). */
.day-rail {
  position: relative;
  flex: 0 0 calc(var(--day-rail-width) - var(--gap));
  width: calc(var(--day-rail-width) - var(--gap));
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--day-rail-bg);
  font-family: var(--font-sans);
  user-select: none;
  touch-action: none;
  cursor: ns-resize;
  overflow: visible;
  z-index: 3;
}

.day-rail.is-dragging {
  cursor: grabbing;
}

.day-rail__body {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: visible;
}

.day-rail__clip {
  position: relative;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.day-rail__track {
  position: absolute;
  left: 0;
  right: 0;
  /* Mild overscan for fractional browse; at rest reads as 7 days (T12 follow-up 3). */
  top: -5%;
  height: 110%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 0;
  pointer-events: none;
  will-change: transform;
  /* The rail unit's slot cap (tokens.css "Day rail type", V3.4 T61) reads this box's height. */
  container-type: size;
}

.day-rail__slot {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: calc(100% / var(--day-rail-slot-count, 7));
  min-height: 0;
  pointer-events: auto;
}

.day-rail__day {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--day-rail-num);
  cursor: pointer;
  font: inherit;
  line-height: 1;
}

/* The labels hang outside the number without shifting its centre. */
.day-rail__num-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
  transition: translate 0.12s ease;
}

.day-rail__num {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  /* Opacity omitted — handoff exit must not ease 0→1 (white flash). */
  transition:
    font-size 0.12s ease,
    color 0.12s ease,
    font-weight 0.12s ease,
    letter-spacing 0.12s ease,
    line-height 0.12s ease;
}

.day-rail__month {
  position: absolute;
  left: 50%;
  top: 100%;
  transform: translateX(-50%);
  margin-top: 2px;
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  line-height: 1;
  opacity: 0.75;
  white-space: nowrap;
  pointer-events: none;
  transition: opacity 0.12s ease;
}

/* The group rail has a bar. Home has a month at the top right. */
.day-rail__stamp-label,
.day-rail__stamp-bar {
  position: absolute;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.12s ease;
}

.day-rail__stamp-label {
  right: 0;
  bottom: 100%;
  margin-bottom: var(--rail-stamp-gap);
  color: var(--grey);
}

button.day-rail__stamp-label {
  right: calc(var(--u-3) + var(--gap) / 2);
  bottom: calc(50% + var(--lh-rail-focus) / 2);
  padding: 0;
  background: transparent;
  cursor: pointer;
  pointer-events: auto;
}

button.day-rail__stamp-label:is(:hover, :focus-visible) {
  color: var(--ink);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.day-rail--dates .day-rail__callout,
.day-rail--dates .day-rail__stamp-label {
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  line-height: 1;
  white-space: nowrap;
}

.day-rail__stamp-bar {
  left: 0;
  top: 100%;
  margin-top: var(--rail-stamp-gap);
  width: var(--rail-stamp-bar-w);
  height: var(--rail-stamp-bar-h);
  background: var(--day-rail-stamp-bar);
}

.day-rail__slot.is-focus .day-rail__num-wrap {
  translate: var(--rail-stamp-x) 0;
}

.day-rail__slot.is-focus .day-rail__num {
  line-height: var(--lh-rail-focus);
  letter-spacing: var(--tracking-rail-focus);
  color: var(--day-rail-num-focus);
}

.day-rail__slot.is-focus .day-rail__num,
.day-rail--dates.is-sliding .day-rail__slot .day-rail__num {
  font-size: var(--size-rail-slide, var(--size-rail-focus));
  font-weight: var(--weight-rail-slide, var(--weight-rail-focus));
}

.day-rail__slot.is-focus .day-rail__stamp-label,
.day-rail__slot.is-focus .day-rail__stamp-bar {
  opacity: 1;
}

/* A 1st in focus: its month moves up into the stamp. */
.day-rail__slot.is-focus .day-rail__month {
  opacity: 0;
}

.day-rail__slot.is-near .day-rail__num {
  font-size: var(--size-rail-near);
  color: var(--day-rail-num);
}

.day-rail__slot.is-mid .day-rail__num {
  font-size: var(--size-rail-mid);
  color: var(--day-rail-num-muted);
}

.day-rail__slot.is-far .day-rail__num {
  font-size: var(--size-rail-far);
  color: var(--day-rail-num-muted);
  opacity: 0.55;
}

/* Full DayRail height — mid = canvas noon. */
.day-rail__centre {
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  pointer-events: none;
  z-index: 4;
}

/* The look is day-callout.css. Tip peeks ~12px into white rail; body hangs into blue canvas. */
.day-rail__callout {
  position: absolute;
  left: 0;
  top: 50%;
  transform: translate(calc(-100% + var(--callout-tip)), -50%);
  pointer-events: none;
}

/* Home only. Seven stations one eighth of a panel apart, leaving a full day
   after the last station. Moving the whole track keeps the camera's slot
   measurement, fractional translation and the noon positions in agreement. */
.day-rail--dates {
  --day-rail-width: calc(92px + var(--gap));
  --day-rail-bg: var(--white);
  --rail-stop-right: calc(var(--u-2) - 3px);
  --rail-elapsed: color-mix(in srgb, var(--ink) 44%, var(--grey));
  --rail-paper: var(--day-rail-bg);
  --rail-stamp-x: 0px;
  --tracking-rail-focus: -0.025em;
  /* Leave room for both labels in short windows. The track holds seven stops. */
  --rail-focus-cap: 46px;
  --size-rail-focus: min(var(--rail-focus-cap), (100cqh / var(--day-rail-slot-count) - var(--u-4)) / 0.83);
  --lh-rail-focus: calc(var(--size-rail-focus) * 0.83);
}

@media (max-width: 1119px) {
  .day-rail--dates {
    --day-rail-width: calc(88px + var(--gap));
    --rail-focus-cap: 44px;
  }
}

.day-rail--dates .day-rail__track {
  top: 6.25%;
  height: 87.5%;
}

.day-rail__line {
  position: absolute;
  top: 0;
  bottom: 0;
  right: var(--rail-stop-right);
  transform: translateX(50%);
  width: 2px;
  background: color-mix(in srgb, var(--grey) 20%, var(--rail-paper));
  pointer-events: none;
}

.day-rail__elapsed {
  background: var(--rail-elapsed);
}

.day-rail--dates .day-rail__day {
  position: relative;
  padding-right: var(--u-3);
  outline-offset: -3px;
}

.day-rail--dates .day-rail__slot.is-focus {
  position: relative;
}

.day-rail--dates .day-rail__num-wrap {
  width: calc(100% - var(--gap));
}

.day-rail__station {
  position: absolute;
  top: 50%;
  right: var(--rail-stop-right);
  transform: translate(50%, -50%);
  width: var(--u-1);
  height: var(--u-1);
  border-radius: 50%;
  background: var(--rail-elapsed);
}

.is-future .day-rail__station {
  background: color-mix(in srgb, var(--grey) 40%, var(--rail-paper));
}

.is-today .day-rail__station {
  background: var(--day-rail-num-focus);
}

.day-rail:not(.is-sliding) .is-focus .day-rail__station,
.day-rail__ring {
  width: var(--u-2);
  height: var(--u-2);
  border: 4px solid var(--color-mark);
  background: var(--rail-paper);
}

.day-rail__ring {
  z-index: 1;
  pointer-events: none;
}

.day-rail__slot.is-extra {
  position: absolute;
  top: calc(var(--rail-slot-i) * 100% / var(--day-rail-slot-count));
}

.day-rail--dates .day-rail__slot {
  --rail-tone: color-mix(in srgb, var(--grey) 80%, var(--ink));
}

.day-rail--dates .is-future {
  --rail-tone: color-mix(in srgb, var(--grey) 86%, var(--rail-paper));
}

.day-rail--dates .is-near .day-rail__num {
  color: var(--rail-tone);
}

.day-rail--dates .is-mid .day-rail__num,
.day-rail--dates .is-far .day-rail__num {
  font-weight: 400;
  color: color-mix(in srgb, var(--rail-tone) 62%, var(--rail-paper));
}

.day-rail--dates:not(.is-sliding) .day-rail__slot:not(.is-focus) .day-rail__day:is(:hover, :focus-visible) .day-rail__num {
  color: var(--color-mark);
  opacity: 1;
}

.day-rail--dates .day-rail__callout {
  transform: none;
  top: 100%;
  margin-top: var(--rail-stamp-gap);
  color: var(--color-mark);
}

/* One position drives the entire change. A second CSS ease would trail the track on reversal. */
.day-rail:is(.is-sliding, .day-rail--instant) :is(.day-rail__num, .day-rail__month, .day-rail__stamp-label) {
  transition: none;
}

.is-sliding .day-rail__slot {
  --focus: clamp(0, 1 - var(--distance), 1);
  --near: clamp(0, 2 - var(--distance), 1);
  --mid: clamp(0, 3 - var(--distance), 1);
  --label-range: 0.32;
  --label: clamp(0, 1 - var(--distance) / var(--label-range), 1);
  opacity: clamp(0, 4 - var(--distance), 1);
}

.day-rail--dates.is-sliding .day-rail__num {
  --tone: color-mix(in srgb, var(--rail-tone) calc(62% + 38% * var(--near)), var(--rail-paper));
  color: color-mix(in srgb, var(--day-rail-num-focus) calc(100% * var(--focus)), var(--tone));
  opacity: calc(0.55 + 0.45 * var(--mid));
  --size-rail-slide: calc(var(--size-rail-far)
    + var(--mid) * (var(--size-rail-mid) - var(--size-rail-far))
    + var(--near) * (var(--size-rail-near) - var(--size-rail-mid))
    + var(--focus) * (var(--size-rail-focus) - var(--size-rail-near)));
  --weight-rail-slide: calc(400 + 300 * var(--near) + (var(--weight-rail-focus) - 700) * var(--focus));
  letter-spacing: calc(var(--tracking-rail-focus) * var(--focus));
  line-height: calc(1 - 0.17 * var(--focus));
}

.is-sliding .day-rail__slot .day-rail__station {
  opacity: clamp(0, (var(--distance) - 0.12) / 0.1, 1);
}

.is-sliding .day-rail__callout,
.is-sliding .day-rail__slot .day-rail__stamp-label {
  opacity: var(--label);
}

.is-sliding .day-rail__slot .day-rail__month {
  /* Clear the space under the 1st before the weekday appears there. */
  opacity: calc(0.75 * (1 - var(--focus) / (1 - var(--label-range))));
}

/* T12: mount load-in — knobs in lib/motion/railLoadIn.ts */
.day-rail--load-in {
  transform: translateY(calc(-1 * var(--rail-shell-travel)));
}

.day-rail--load-in.day-rail--load-in-play {
  transition: transform var(--rail-shell-ms) var(--rail-ease);
  transform: translateY(0);
}

.day-rail--load-in .day-rail__slot {
  opacity: 0;
  transform: translateY(calc(-1 * var(--rail-neighbour-travel)));
}

.day-rail--load-in.day-rail--load-in-play .day-rail__slot {
  animation: day-rail-slot-in var(--rail-neighbour-ms) var(--rail-ease) forwards;
  animation-delay: calc(
    var(--rail-focus-delay) + var(--rail-slot-i, 0) * var(--rail-neighbour-stagger)
  );
}

.day-rail--load-in.day-rail--load-in-play .day-rail__slot.is-focus {
  animation-duration: var(--rail-focus-ms);
}

.day-rail--load-in .day-rail__callout {
  opacity: 0;
}

.day-rail--load-in.day-rail--load-in-play .day-rail__callout {
  animation: day-rail-fade-in var(--rail-chrome-ms) var(--rail-ease) forwards;
  animation-delay: var(--rail-chrome-delay);
}

@keyframes day-rail-slot-in {
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

@keyframes day-rail-fade-in {
  to {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .day-rail--load-in,
  .day-rail--load-in.day-rail--load-in-play {
    transform: none !important;
    transition: none !important;
  }

  .day-rail--load-in .day-rail__slot,
  .day-rail--load-in .day-rail__callout,
  .day-rail--load-in.day-rail--load-in-play .day-rail__slot,
  .day-rail--load-in.day-rail--load-in-play .day-rail__callout {
    opacity: 1 !important;
    transform: none !important;
    animation: none !important;
  }

  /* The sandbox keeps its short size and colour ease. Home's date switch is instant. */
  .day-rail__num {
    transition: font-size 0.12s ease, color 0.12s ease;
  }

  .day-rail__num-wrap,
  .day-rail__month,
  .day-rail__stamp-label,
  .day-rail__stamp-bar {
    transition: none;
  }
}
</style>
