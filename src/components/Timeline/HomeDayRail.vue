<script setup lang="ts">
// Home's day rail (V3.3 T42): the shared DayRail with the dates around the focus, plus the
// year-corner calendar — corner pose, smudge, month spiral and the fly-over handoff.
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from "vue";
import DayRail from "./DayRail.vue";
import MonthSpiralPicker, { type HandoffGeometry, type HandoffSlotGeom } from "./MonthSpiralPicker.vue";
import { HOME_HISTORY } from "../../composables/canvasHistory";
import { previewOf } from "../../composables/canvasStyles";
import { overlayOwnsKeys } from "../../composables/keyGuard";
import { useActivities } from "../../composables/useActivities";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { currentTime } from "../../composables/useNowCluster";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
import { prefersReducedMotion, runSpringFrameLoop, SpringValue } from "../../lib/timeline/spring";
import {
  CAL_CORNER_SMUDGE_SPRING,
  CAL_CORNER_TRI_SPRING,
  CAL_CORNER_YEAR_SPRING,
  calCornerMotion,
} from "../../lib/motion/calCorner";
import { formatLocalDate, parseLocalDate } from "../../lib/timeline/timeMath";
import { dateRailSlots, RAIL_RADIUS, railTimeOffset } from "../../lib/timeline/railSlots";

const SLOT_COUNT = RAIL_RADIUS * 2 + 1;
const DAY_NOON = 12 * 60;

const viewport = useTimelineViewport();
const { focusedDate, jumpToDate, exitDayPick, dayPickActive } = viewport;
const { selectedId } = useActivities();
const { precisionBusy } = useCreateMethod();
const timeOffset = computed(() => railTimeOffset(focusedDate.value, currentTime.value));

const rail = ref<{ railEl: HTMLElement | null; cancelPickCoast: () => void } | null>(null);
const cornerEl = ref<HTMLElement | null>(null);
const calendarOpen = ref(false);
const handoffActive = ref(false);
/** Brief window after handoff exit: kill opacity/font transitions on chrome. */
const handoffSettling = ref(false);
let handoffSettleTimer: ReturnType<typeof setTimeout> | null = null;
/** True while Cal day-select handoff owns the next corner settle. */
let expectHandoffCornerSettle = false;

/** Year-corner pose (T13). */
const cornerMounted = ref(false);
const cornerOpening = ref(false);
const smudgeActive = ref(false);
const smudgeFading = ref(false);
const smudge = reactive({
  x: 0,
  y: 0,
  r: 0,
  opacity: 1,
});
const cornerTri = reactive({ x: 0, y: 0, rot: 0 });
const cornerYearPose = reactive({ x: 0, y: 0, opacity: 1 });

let cornerSpringStop: (() => void) | null = null;
let yearSettleTimer: ReturnType<typeof setTimeout> | null = null;
let openFadeTimer: ReturnType<typeof setTimeout> | null = null;
let smudgeFadeTimer: ReturnType<typeof setTimeout> | null = null;
let smudgeOpenedCal = false;

const triXSpring = new SpringValue(0, CAL_CORNER_TRI_SPRING);
const triYSpring = new SpringValue(0, CAL_CORNER_TRI_SPRING);
const triRotSpring = new SpringValue(0, CAL_CORNER_TRI_SPRING);
const yearXSpring = new SpringValue(0, CAL_CORNER_YEAR_SPRING);
const yearYSpring = new SpringValue(0, CAL_CORNER_YEAR_SPRING);
const yearOpSpring = new SpringValue(1, CAL_CORNER_YEAR_SPRING);
const smudgeRSpring = new SpringValue(0, CAL_CORNER_SMUDGE_SPRING);

const extraDays = computed(() => Math.sign(viewport.railSlide.value) * Math.ceil(Math.abs(viewport.railSlide.value)));
const slots = computed(() => dateRailSlots(focusedDate.value, extraDays.value));
const railClasses = computed(() => ({
  "day-rail--handoff": handoffActive.value,
  "day-rail--handoff-settle": handoffSettling.value,
}));

const focusYear = computed(() => String(parseLocalDate(focusedDate.value).getFullYear()));

const cornerVisible = computed(
  () => cornerMounted.value && !handoffActive.value && !calendarOpen.value && !smudgeActive.value,
);

const cornerBtnStyle = computed(() => ({
  transform: `translate3d(${cornerTri.x}px, ${cornerTri.y}px, 0) rotate(${cornerTri.rot}deg)`,
}));

const cornerYearStyle = computed(() => ({
  transform: `translate(-50%, -50%) rotate(-45deg) translate(${cornerYearPose.x}px, ${cornerYearPose.y}px)`,
  opacity: cornerYearPose.opacity,
}));

const smudgeStyle = computed(() => {
  const d = Math.max(0, smudge.r) * 2;
  return {
    left: `${smudge.x}px`,
    top: `${smudge.y}px`,
    width: `${d}px`,
    height: `${d}px`,
    opacity: smudge.opacity,
  };
});

/** Rail gestures wait while the calendar owns the screen. */
function railBlocked(): boolean {
  return handoffActive.value || calendarOpen.value || cornerOpening.value;
}

// The clock can advance while a person is busy. Only the idle, still-following canvas moves with it.
watch(() => formatLocalDate(currentTime.value), (_, previousDay) => {
  if (railBlocked() || selectedId.value != null || precisionBusy.value || previewOf(HOME_HISTORY)) return;
  if (overlayOwnsKeys() || document.querySelector(".canvas-scroll:active, .day-rail:active, input:focus, textarea:focus")) return;
  viewport.followAtMidnight(previousDay);
});

function cancelPickCoast() {
  rail.value?.cancelPickCoast();
}

/** CommitPrep: hide chrome then jump so measure targets final pose. */
function onHandoffStart(iso: string) {
  cancelPickCoast();
  handoffActive.value = true;
  jumpToDate(iso, DAY_NOON);
}

/** After anim3 (or reduce-motion): unhide chrome under fly; picker closes via update:open. */
function onSpiralSelect(_iso: string) {
  expectHandoffCornerSettle = true;
  // D: no opacity ease 0→1 when removing day-rail--handoff
  if (handoffSettleTimer) clearTimeout(handoffSettleTimer);
  handoffSettling.value = true;
  handoffActive.value = false;
  handoffSettleTimer = setTimeout(() => {
    handoffSettling.value = false;
    handoffSettleTimer = null;
    if (expectHandoffCornerSettle) {
      expectHandoffCornerSettle = false;
      playCornerSettle();
    }
  }, 80);
}

function slotGeometry(slot: HTMLElement): HandoffSlotGeom | null {
  const num = slot.querySelector(".day-rail__num") as HTMLElement | null;
  if (!num) return null;
  const r = num.getBoundingClientRect();
  const cs = getComputedStyle(num);
  return {
    cx: r.left + r.width / 2,
    cy: r.top + r.height / 2,
    fontPx: Number.parseFloat(cs.fontSize) || 24,
    weight: cs.fontWeight,
    color: cs.color,
    // During handoff chrome is opacity:0 — derive tier opacity from slot class.
    opacity: slot.classList.contains("is-far") ? 0.55 : 1,
  };
}

function boxOf(el: Element | null | undefined): HandoffGeometry["station"] {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

/** Where the stamp's month label sits (or would sit) above the focus numeral (V3.2 T29). */
function monthGeometry(root: HTMLElement, callR: DOMRect): HandoffGeometry["month"] {
  const focusSlot = root.querySelector(".day-rail__slot.is-focus") as HTMLElement | null;
  const label = boxOf(focusSlot?.querySelector(".day-rail__stamp-label"));
  if (label) return label;
  const fr = (focusSlot?.querySelector(".day-rail__num") as HTMLElement | null)?.getBoundingClientRect();
  return {
    left: fr ? fr.left : callR.left,
    top: fr ? fr.top - 16 : callR.top - 16,
    width: 24,
    height: 11,
  };
}

/**
 * Measure every slot centre + callout/month for the flying overlay.
 * Call after jumpToDate + nextTick while handoffActive (chrome opacity 0).
 */
function measureHandoffGeometry(): HandoffGeometry | null {
  const root = rail.value?.railEl;
  if (!root) return null;
  const slotEls = root.querySelectorAll(".day-rail__slot");
  if (slotEls.length < SLOT_COUNT) return null;
  const slots: HandoffSlotGeom[] = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const geom = slotGeometry(slotEls[i] as HTMLElement);
    if (!geom) return null;
    slots.push(geom);
  }
  const calloutEl = root.querySelector(".day-rail__callout") as HTMLElement | null;
  if (!calloutEl) return null;
  const callR = calloutEl.getBoundingClientRect();
  return {
    slots,
    callout: { left: callR.left, top: callR.top, width: callR.width, height: callR.height },
    month: monthGeometry(root, callR),
    station: boxOf(root.querySelector(".day-rail__slot.is-focus .day-rail__station")),
  };
}

function stopCornerSprings() {
  cornerSpringStop?.();
  cornerSpringStop = null;
}

function syncCornerFromSprings() {
  cornerTri.x = triXSpring.value;
  cornerTri.y = triYSpring.value;
  cornerTri.rot = triRotSpring.value;
  cornerYearPose.x = yearXSpring.value;
  cornerYearPose.y = yearYSpring.value;
  cornerYearPose.opacity = yearOpSpring.value;
}

function clearYearSettleTimer() {
  if (yearSettleTimer) {
    clearTimeout(yearSettleTimer);
    yearSettleTimer = null;
  }
}

function jumpCornerIdle() {
  stopCornerSprings();
  clearYearSettleTimer();
  triXSpring.jump(0);
  triYSpring.jump(0);
  triRotSpring.jump(0);
  yearXSpring.jump(0);
  yearYSpring.jump(0);
  yearOpSpring.jump(1);
  syncCornerFromSprings();
  cornerMounted.value = true;
}

function poseCornerFromSettleStart() {
  triXSpring.jump(calCornerMotion.triFromX);
  triYSpring.jump(calCornerMotion.triFromY);
  triRotSpring.jump(calCornerMotion.triFromRot);
  yearXSpring.jump(calCornerMotion.yearFromX);
  yearYSpring.jump(calCornerMotion.yearFromY);
  yearOpSpring.jump(0);
  syncCornerFromSprings();
}

function playCornerSettle() {
  if (calendarOpen.value || handoffActive.value || cornerOpening.value) return;
  cornerMounted.value = true;
  if (prefersReducedMotion()) {
    jumpCornerIdle();
    return;
  }
  stopCornerSprings();
  clearYearSettleTimer();
  poseCornerFromSettleStart();
  triXSpring.setTarget(0);
  triYSpring.setTarget(0);
  triRotSpring.setTarget(0);
  cornerSpringStop = runSpringFrameLoop([triXSpring, triYSpring, triRotSpring], syncCornerFromSprings);
  yearSettleTimer = setTimeout(() => {
    yearSettleTimer = null;
    yearXSpring.setTarget(0);
    yearYSpring.setTarget(0);
    yearOpSpring.setTarget(1);
    // Restart loop — triangle may already be at rest (cancel fn still set).
    stopCornerSprings();
    cornerSpringStop = runSpringFrameLoop(
      [triXSpring, triYSpring, triRotSpring, yearXSpring, yearYSpring, yearOpSpring],
      syncCornerFromSprings,
    );
  }, calCornerMotion.yearDelayMs);
}

function coverRadiusPx(ox: number, oy: number): number {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const corners = [
    [0, 0],
    [w, 0],
    [0, h],
    [w, h],
  ] as const;
  let max = 0;
  for (const [cx, cy] of corners) {
    const d = Math.hypot(cx - ox, cy - oy);
    if (d > max) max = d;
  }
  return max * calCornerMotion.smudgeOvershoot;
}

function clearOpenTimers() {
  if (openFadeTimer) {
    clearTimeout(openFadeTimer);
    openFadeTimer = null;
  }
  if (smudgeFadeTimer) {
    clearTimeout(smudgeFadeTimer);
    smudgeFadeTimer = null;
  }
}

function finishSmudge() {
  stopCornerSprings();
  smudgeActive.value = false;
  smudgeFading.value = false;
  smudge.r = 0;
  smudge.opacity = 1;
  cornerOpening.value = false;
  smudgeOpenedCal = false;
}

/** Past the open threshold: open the calendar and fade the smudge out under it. */
function openCalFromSmudge() {
  smudgeOpenedCal = true;
  calendarOpen.value = true;
  smudgeFading.value = true;
  const startOp = smudge.opacity;
  const t0 = performance.now();
  const fade = (now: number) => {
    if (!smudgeActive.value) return;
    const u = Math.min(1, (now - t0) / calCornerMotion.smudgeFadeMs);
    smudge.opacity = startOp * (1 - u);
    if (u < 1) {
      requestAnimationFrame(fade);
    } else {
      finishSmudge();
    }
  };
  requestAnimationFrame(fade);
}

function startSmudgeExpand(ox: number, oy: number) {
  const maxR = coverRadiusPx(ox, oy);
  smudge.x = ox;
  smudge.y = oy;
  smudge.r = 0;
  smudge.opacity = 1;
  smudgeActive.value = true;
  smudgeFading.value = false;
  smudgeOpenedCal = false;
  smudgeRSpring.jump(0);
  smudgeRSpring.setTarget(maxR);
  stopCornerSprings();
  cornerSpringStop = runSpringFrameLoop([smudgeRSpring], () => {
    smudge.r = smudgeRSpring.value;
    const progress = maxR > 0 ? smudge.r / maxR : 1;
    if (!smudgeOpenedCal && progress >= calCornerMotion.smudgeOpenAt) openCalFromSmudge();
  });
}

function openCalendarFromCorner() {
  cancelPickCoast();
  if (handoffActive.value || calendarOpen.value || cornerOpening.value) return;
  if (dayPickActive.value) {
    exitDayPick();
  }

  // Interrupt settle mid-pose (keep current values).
  stopCornerSprings();
  clearYearSettleTimer();
  clearOpenTimers();

  if (prefersReducedMotion()) {
    jumpCornerIdle();
    calendarOpen.value = true;
    return;
  }

  cornerOpening.value = true;
  const rect = cornerEl.value?.getBoundingClientRect();
  const ox = rect ? rect.right : window.innerWidth;
  const oy = rect ? rect.bottom : window.innerHeight;

  yearOpSpring.setTarget(0);
  cornerSpringStop = runSpringFrameLoop(
    [yearOpSpring, yearXSpring, yearYSpring, triXSpring, triYSpring, triRotSpring],
    syncCornerFromSprings,
  );

  openFadeTimer = setTimeout(() => {
    openFadeTimer = null;
    stopCornerSprings();
    syncCornerFromSprings();
    startSmudgeExpand(ox, oy);
  }, calCornerMotion.yearFadeMs);
}

function onCornerClick(e: Event) {
  e.stopPropagation();
  openCalendarFromCorner();
}

watch(viewport.calendarRequestId, openCalendarFromCorner);

watch(calendarOpen, (open, wasOpen) => {
  if (open) return;
  if (!wasOpen) return;
  // Esc / right-click peel (no handoff): settle after Cal leaves.
  if (expectHandoffCornerSettle || handoffActive.value) return;
  nextTick(() => {
    if (!calendarOpen.value && !handoffActive.value) {
      playCornerSettle();
    }
  });
});

onMounted(() => {
  // The rail plays its load-in; the corner waits in its start pose, then settles (load-in-done).
  if (prefersReducedMotion()) jumpCornerIdle();
  else poseCornerFromSettleStart();
});

onUnmounted(() => {
  stopCornerSprings();
  clearOpenTimers();
  clearYearSettleTimer();
  if (handoffSettleTimer) {
    clearTimeout(handoffSettleTimer);
    handoffSettleTimer = null;
  }
});
</script>

<template>
  <DayRail
    ref="rail"
    :camera="viewport"
    :slots="slots"
    :time-offset="timeOffset"
    label="Day rail"
    current-aria="date"
    :classes="railClasses"
    :blocked="railBlocked"
    :is-focus="(iso) => iso === focusedDate"
    :jump-to="(iso) => jumpToDate(iso, DAY_NOON)"
    @engage="calendarOpen = false"
    @load-in-done="playCornerSettle"
  >
    <template #overlay>
      <button
        v-show="cornerVisible"
        ref="cornerEl"
        type="button"
        class="day-rail__cal-corner"
        :style="cornerBtnStyle"
        :aria-expanded="calendarOpen"
        aria-haspopup="dialog"
        :aria-label="`Open calendar, ${focusYear}`"
        @click="onCornerClick"
        @pointerdown.stop
        @wheel.stop
      >
        <span class="day-rail__cal-corner-fill" aria-hidden="true" />
        <span class="day-rail__cal-corner-year" :style="cornerYearStyle" aria-hidden="true">{{ focusYear }}</span>
      </button>

      <MonthSpiralPicker
        v-model:open="calendarOpen"
        :anchor-date="focusedDate"
        :measure-handoff="measureHandoffGeometry"
        @handoff-start="onHandoffStart"
        @select="onSpiralSelect"
      />
    </template>
  </DayRail>

  <Teleport to="body">
    <div
      v-if="smudgeActive"
      class="cal-corner-smudge"
      :class="{ 'is-fading': smudgeFading }"
      :style="smudgeStyle"
      aria-hidden="true"
    />
  </Teleport>
</template>

<style scoped>
/* Part 3: hide live chrome while flying overlay owns the pose (layout kept).
   !important + visibility beat focus/far opacity rules; no 0.12s opacity leak. */
.day-rail--handoff :deep(.day-rail__track) {
  pointer-events: none;
}

.day-rail--handoff :deep(.day-rail__num),
.day-rail--handoff :deep(.day-rail__month),
.day-rail--handoff :deep(.day-rail__stamp-label),
.day-rail--handoff :deep(.day-rail__station),
.day-rail--handoff :deep(.day-rail__callout),
.day-rail--handoff .day-rail__cal-corner {
  opacity: 0 !important;
  visibility: hidden;
  transition: none;
}

/* D: pop chrome in at full opacity (no 0.12s opacity ease under fly teardown). */
.day-rail--handoff-settle :deep(.day-rail__num),
.day-rail--handoff-settle :deep(.day-rail__month),
.day-rail--handoff-settle :deep(.day-rail__stamp-label),
.day-rail--handoff-settle :deep(.day-rail__station),
.day-rail--handoff-settle :deep(.day-rail__callout) {
  transition: none !important;
}

/*
 * T13: year-corner Cal entry — right triangle, bottom-right of rail.
 * The square fold leaves the seventh station clear on small screens.
 */
.day-rail__cal-corner {
  position: absolute;
  right: 0;
  bottom: 0;
  z-index: 6;
  width: 52%;
  aspect-ratio: 1;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  font: inherit;
  color: var(--color-text);
  overflow: visible;
  clip-path: polygon(100% 0, 100% 100%, 0 100%);
  transform-origin: 100% 100%;
  will-change: transform;
}

.day-rail__cal-corner-fill {
  position: absolute;
  inset: 0;
  background: var(--cal-fold);
  pointer-events: none;
}

.day-rail__cal-corner-year {
  position: absolute;
  left: 66%;
  top: 66%;
  font-size: var(--size-label);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
  line-height: 1;
  white-space: nowrap;
  color: var(--color-on-accent);
  pointer-events: none;
  will-change: transform, opacity;
}

.day-rail--load-in .day-rail__cal-corner {
  visibility: hidden;
}

@media (prefers-reduced-motion: reduce) {
  .day-rail--load-in .day-rail__cal-corner {
    visibility: visible !important;
  }
}
</style>

<style>
/* Teleported smudge — unscoped. Below Cal (z 80). */
.cal-corner-smudge {
  position: fixed;
  z-index: 75;
  border-radius: 50%;
  background: var(--cal-surface);
  transform: translate(-50%, -50%);
  pointer-events: none;
  will-change: width, height, opacity;
}
</style>
