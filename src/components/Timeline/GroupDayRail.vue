<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useGroupSandboxCamera } from "../../composables/useGroupSandboxCamera";
import {
  COAST_RATE_PAGE,
  DAY_PICK_DWELL_MS,
  VelocityTracker,
  createRailRecenter,
  createReleaseCoast,
} from "../../lib/timeline/inertialCoast";
import { prefersReducedMotion } from "../../lib/timeline/spring";
import { railLoadIn, railLoadInCssVars } from "../../lib/motion/railLoadIn";
import {
  DAY_VIEWPORTS_AT_100,
} from "../../lib/timeline/timeMath";
import {
  GROUP_DAY_RAIL_RADIUS,
  GROUP_SPAN_DAYS,
} from "../../lib/timeline/groupSpan";

const RAIL_RADIUS = GROUP_DAY_RAIL_RADIUS;
const SLOT_COUNT = RAIL_RADIUS * 2 + 1;
const WHEEL_PX_PER_DAY = 48;
const RAIL_SPEED_CAP = 0.015;
const RAIL_STOP_SPEED = 0.00004;

const {
  focusedDay,
  jumpToDay,
  enterDayPick,
  exitDayPick,
  exitDayPickAtCentreHour,
  dayPickActive,
  dayBrowseProgress,
  viewportHeight,
  nudgeDayBrowse,
  settleDayBrowse,
  syncDayBrowseFromFocus,
} = useGroupSandboxCamera();

interface RailSlot {
  offset: number;
  day: number | null;
}

const railEl = ref<HTMLElement | null>(null);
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

const railCenter = ref(0);
const railCentering = ref(false);
const railRecenter = createRailRecenter((value, active) => {
  railCenter.value = value;
  railCentering.value = active;
});

function liveRailFrac(): number {
  const p = dayBrowseProgress.value;
  return p - Math.round(p);
}

const railFrac = computed(() => {
  if (railCentering.value) return railCenter.value;
  if (!dayPickActive.value) return 0;
  return liveRailFrac();
});

const railTrackStyle = computed(() => ({
  transform: `translate3d(0, calc(${railFrac.value} * -100% / ${SLOT_COUNT}), 0)`,
}));

const railRootStyle = computed(() => ({
  "--day-rail-slot-count": SLOT_COUNT,
  ...railMotionVars,
}));

const slots = computed((): RailSlot[] => {
  const focus = focusedDay.value;
  const out: RailSlot[] = [];
  for (let offset = -RAIL_RADIUS; offset <= RAIL_RADIUS; offset++) {
    const day = focus + offset;
    out.push({
      offset,
      day: day >= 1 && day <= GROUP_SPAN_DAYS ? day : null,
    });
  }
  return out;
});

const focusCallout = computed(() => `Day ${focusedDay.value}`);

function measureFocusSlotHeight(): number {
  const root = railEl.value;
  if (!root) return viewportHeight.value / SLOT_COUNT;
  const focus = root.querySelector(
    ".day-rail__slot.is-focus",
  ) as HTMLElement | null;
  if (focus && focus.clientHeight > 0) return focus.clientHeight;
  return root.clientHeight / SLOT_COUNT;
}

function targetDayPickZoom(): number {
  const slotH = measureFocusSlotHeight();
  const vh = Math.max(1, viewportHeight.value);
  return (slotH / (vh * DAY_VIEWPORTS_AT_100)) * 100;
}

const pickCoast = createReleaseCoast({
  rate: COAST_RATE_PAGE,
  stopSpeed: RAIL_STOP_SPEED,
  speedCap: RAIL_SPEED_CAP,
  dwellMs: DAY_PICK_DWELL_MS,
  applyDelta: (delta) => {
    const before = dayBrowseProgress.value;
    nudgeDayBrowse(delta);
    return Math.abs(dayBrowseProgress.value - before) > 1e-8;
  },
  onCommit: () => {
    if (dragging.value) return;
    exitDayPickAtCentreHour();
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
  if (!dayPickActive.value) syncDayBrowseFromFocus();
  enterDayPick(targetDayPickZoom());
}

function onSelect(day: number) {
  if (suppressDayClick) {
    suppressDayClick = false;
    return;
  }
  cancelPickCoast();
  if (dayPickActive.value) {
    settleDayBrowse(() => exitDayPick(day));
    return;
  }
  if (day === focusedDay.value) return;
  jumpToDay(day);
}

function distClass(offset: number): string {
  const a = Math.abs(offset);
  if (a === 0) return "is-focus";
  if (a === 1) return "is-near";
  if (a === 2) return "is-mid";
  return "is-far";
}

function onWheel(e: WheelEvent) {
  e.preventDefault();
  e.stopPropagation();
  railRecenter.cancel();
  engageDayPick();
  const now = performance.now();
  nudgeDayBrowse(e.deltaY / WHEEL_PX_PER_DAY);
  railVelocity.note(dayBrowseProgress.value, now);
  const gap = lastWheelAt === 0 ? 81 : now - lastWheelAt;
  lastWheelAt = now;
  pickCoast.fling(gap > 80 ? 0 : railVelocity.velocity(now));
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  dragging.value = true;
  dragMoved = false;
  suppressDayClick = false;
  dragPointerId = e.pointerId;
  cancelPickCoast();
  lastWheelAt = 0;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value || e.pointerId !== dragPointerId) return;
  if (Math.abs(e.movementY) < 1) return;
  if (!dragMoved) {
    dragMoved = true;
    engageDayPick();
  }
  const slotH = measureFocusSlotHeight();
  if (slotH <= 0) return;
  nudgeDayBrowse(-e.movementY / slotH);
  railVelocity.note(dayBrowseProgress.value);
}

function onPointerUp(e: PointerEvent) {
  if (e.pointerId !== dragPointerId) return;
  dragging.value = false;
  dragPointerId = null;
  try {
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  } catch {
    /* already released */
  }
  if (dragMoved) {
    suppressDayClick = true;
    pickCoast.fling(railVelocity.velocity());
  } else if (dayPickActive.value) {
    pickCoast.fling(0);
  }
  dragMoved = false;
  railVelocity.clear();
}

function playLoadIn() {
  if (loadInTimer) {
    clearTimeout(loadInTimer);
    loadInTimer = null;
  }
  if (prefersReducedMotion()) {
    loadInArmed.value = false;
    loadInPlay.value = false;
    return;
  }
  loadInArmed.value = false;
  loadInPlay.value = false;
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      loadInArmed.value = true;
      requestAnimationFrame(() => {
        loadInPlay.value = true;
      });
    });
  });
  loadInTimer = setTimeout(() => {
    loadInArmed.value = false;
    loadInPlay.value = false;
    loadInTimer = null;
  }, railLoadIn.cleanupMs);
}

onMounted(() => {
  playLoadIn();
});

onUnmounted(() => {
  pickCoast.dispose();
  railRecenter.dispose();
  if (loadInTimer) {
    clearTimeout(loadInTimer);
    loadInTimer = null;
  }
});
</script>

<template>
  <nav
    ref="railEl"
    class="day-rail"
    :class="{
      'is-dragging': dragging,
      'is-picking': dayPickActive,
      'day-rail--load-in': loadInArmed,
      'day-rail--load-in-play': loadInPlay,
    }"
    :style="railRootStyle"
    role="navigation"
    aria-label="Group day rail"
    @wheel="onWheel"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerUp"
  >
    <div class="day-rail__body">
      <div class="day-rail__clip">
        <div class="day-rail__track" :style="railTrackStyle">
          <div
            v-for="slot in slots"
            :key="slot.offset"
            class="day-rail__slot"
            :class="distClass(slot.offset)"
            :style="{ '--rail-slot-i': slot.offset + RAIL_RADIUS }"
          >
            <button
              v-if="slot.day != null"
              type="button"
              class="day-rail__day"
              :aria-current="slot.offset === 0 ? 'true' : undefined"
              :aria-label="`Day ${slot.day}`"
              @click.stop="onSelect(slot.day)"
            >
              <span class="day-rail__num-wrap">
                <span class="day-rail__num">{{ slot.day }}</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <div class="day-rail__centre" aria-hidden="true">
      <div class="day-rail__callout">{{ focusCallout }}</div>
    </div>
  </nav>
</template>

<style scoped>
.day-rail {
  position: relative;
  flex: 0 0 var(--day-rail-width);
  width: var(--day-rail-width);
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--day-rail-bg);
  border-left: 1px solid var(--color-border);
  box-shadow: inset -1px 0 0 rgba(26, 29, 36, 0.04);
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

.day-rail.is-picking {
  box-shadow:
    inset -1px 0 0 rgba(26, 29, 36, 0.04),
    inset 0 0 0 1px rgba(43, 108, 176, 0.25);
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
  top: -5%;
  height: 110%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 0;
  pointer-events: none;
  will-change: transform;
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

.day-rail__num-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  line-height: 1;
}

.day-rail__num {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  transition: font-size 0.12s ease, color 0.12s ease;
}

.day-rail__slot.is-focus .day-rail__num {
  font-size: clamp(2.5rem, 6vh, 4rem);
  font-weight: 700;
  color: var(--day-rail-num-focus);
}

.day-rail__slot.is-near .day-rail__num {
  font-size: 2.1rem;
  color: var(--day-rail-num);
}

.day-rail__slot.is-mid .day-rail__num {
  font-size: 1.9rem;
  color: var(--day-rail-num-muted);
}

.day-rail__slot.is-far .day-rail__num {
  font-size: 1.7rem;
  color: var(--day-rail-num-muted);
  opacity: 0.55;
}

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

.day-rail__callout {
  --callout-tip: 12px;
  position: absolute;
  left: 0;
  top: 50%;
  transform: translate(calc(-100% + var(--callout-tip)), -50%);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  padding: 4px calc(var(--callout-tip) + 8px) 4px 8px;
  background: var(--day-rail-marker);
  color: #ffffff;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.02em;
  line-height: 1.2;
  border-radius: 0;
  clip-path: polygon(
    0 0,
    calc(100% - var(--callout-tip)) 0,
    100% 50%,
    calc(100% - var(--callout-tip)) 100%,
    0 100%
  );
  pointer-events: none;
}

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
}

:global(html.reduce-motion) .day-rail--load-in,
:global(html.reduce-motion) .day-rail--load-in.day-rail--load-in-play {
  transform: none !important;
  transition: none !important;
}

:global(html.reduce-motion) .day-rail--load-in .day-rail__slot,
:global(html.reduce-motion) .day-rail--load-in .day-rail__callout,
:global(html.reduce-motion) .day-rail--load-in.day-rail--load-in-play .day-rail__slot,
:global(html.reduce-motion) .day-rail--load-in.day-rail--load-in-play .day-rail__callout {
  opacity: 1 !important;
  transform: none !important;
  animation: none !important;
}
</style>
