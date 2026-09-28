<script setup lang="ts">
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from "vue";
import MonthSpiralPicker from "./MonthSpiralPicker.vue";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
import {
  COAST_RATE_PAGE,
  DAY_PICK_DWELL_MS,
  VelocityTracker,
  createRailRecenter,
  createReleaseCoast,
} from "../../lib/timeline/inertialCoast";
import {
  prefersReducedMotion,
  runSpringFrameLoop,
  SpringValue,
} from "../../lib/timeline/spring";
import {
  railLoadIn,
  railLoadInCssVars,
} from "../../lib/motion/railLoadIn";
import {
  CAL_CORNER_SMUDGE_SPRING,
  CAL_CORNER_TRI_SPRING,
  CAL_CORNER_YEAR_SPRING,
  calCornerMotion,
} from "../../lib/motion/calCorner";
import {
  addDays,
  DAY_VIEWPORTS_AT_100,
  formatWeekdayShort,
  parseLocalDate,
} from "../../lib/timeline/timeMath";

const RAIL_RADIUS = 3;
const SLOT_COUNT = RAIL_RADIUS * 2 + 1;
/** Pixels of wheel delta ≈ one day of browse progress (T09 seamless). */
const WHEEL_PX_PER_DAY = 48;
const DAY_NOON = 12 * 60;
/** Days per ms. A fast flick coasts about a week, then the tail dies. */
const RAIL_SPEED_CAP = 0.015;
const RAIL_STOP_SPEED = 0.00004;

const {
  focusedDate,
  jumpToDate,
  enterDayPick,
  exitDayPick,
  exitDayPickAtCentreHour,
  dayPickActive,
  dayBrowseProgress,
  viewportHeight,
  nudgeDayBrowse,
  settleDayBrowse,
  syncDayBrowseFromFocus,
} = useTimelineViewport();

/** Geometry for T11 Part 3 handoff (centre 7 of 9 rail slots). */
interface HandoffSlotGeom {
  cx: number;
  cy: number;
  fontPx: number;
  /** Live DayRail numeral color (computed). */
  color: string;
  /** Live DayRail numeral opacity (computed). */
  opacity: number;
}

interface HandoffGeometry {
  slots: HandoffSlotGeom[];
  callout: { left: number; top: number; width: number; height: number };
  month: { left: number; top: number; width: number; height: number };
}

const railEl = ref<HTMLElement | null>(null);
const cornerEl = ref<HTMLElement | null>(null);
const calendarOpen = ref(false);
const handoffActive = ref(false);
/** Brief window after handoff exit: kill opacity/font transitions on chrome. */
const handoffSettling = ref(false);
let handoffSettleTimer: ReturnType<typeof setTimeout> | null = null;
/** True while Cal day-select handoff owns the next corner settle. */
let expectHandoffCornerSettle = false;
/** T12: mount-only load-in (Timeline visit). */
const loadInArmed = ref(false);
const loadInPlay = ref(false);
let loadInTimer: ReturnType<typeof setTimeout> | null = null;
const railMotionVars = railLoadInCssVars();
const dragging = ref(false);
let dragPointerId: number | null = null;
const railVelocity = new VelocityTracker();
let lastWheelAt = 0;
let suppressDayClick = false;
let dragMoved = false;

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

/** Fractional offset for track slide (−0.5…0.5) while seamless browsing. */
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

const focusYear = computed(() =>
  String(parseLocalDate(focusedDate.value).getFullYear()),
);

const cornerVisible = computed(
  () =>
    cornerMounted.value &&
    !handoffActive.value &&
    !calendarOpen.value &&
    !smudgeActive.value,
);

const cornerBtnStyle = computed(() => ({
  transform: `translate3d(${cornerTri.x}px, ${cornerTri.y}px, 0) rotate(${cornerTri.rot}deg)`,
}));

const cornerYearStyle = computed(() => ({
  transform: `translate(-50%, -50%) rotate(-66deg) translate(${cornerYearPose.x}px, ${cornerYearPose.y}px)`,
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

/** Handoff flies every rail slot (±3 = Cal DayBrowse). */
const HANDOFF_SLOT_LO = 0;
const HANDOFF_SLOT_HI = SLOT_COUNT - 1;
interface RailDay {
  iso: string;
  offset: number;
  dayNum: number;
  monthLabel: string | null;
}

const days = computed((): RailDay[] => {
  const focus = focusedDate.value;
  const out: RailDay[] = [];
  for (let offset = -RAIL_RADIUS; offset <= RAIL_RADIUS; offset++) {
    const iso = addDays(focus, offset);
    const d = parseLocalDate(iso);
    const showMonth = offset === 0 || d.getDate() === 1;
    out.push({
      iso,
      offset,
      dayNum: d.getDate(),
      monthLabel: showMonth
        ? d.toLocaleDateString("en-GB", { month: "short" })
        : null,
    });
  }
  return out;
});

const focusWeekday = computed(() => formatWeekdayShort(focusedDate.value));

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
  calendarOpen.value = false;
  if (!dayPickActive.value) {
    syncDayBrowseFromFocus();
  }
  enterDayPick(targetDayPickZoom());
}

function onSelect(iso: string) {
  if (suppressDayClick) {
    suppressDayClick = false;
    return;
  }
  cancelPickCoast();
  calendarOpen.value = false;
  if (dayPickActive.value) {
    settleDayBrowse(() => exitDayPick(iso));
    return;
  }
  if (iso === focusedDate.value) return;
  jumpToDate(iso, DAY_NOON);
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

/**
 * Measure centre-7 slot centres + callout/month for flying overlay.
 * Call after jumpToDate + nextTick while handoffActive (chrome opacity 0).
 */
function measureHandoffGeometry(): HandoffGeometry | null {
  const root = railEl.value;
  if (!root) return null;
  const slotEls = root.querySelectorAll(".day-rail__slot");
  if (slotEls.length < SLOT_COUNT) return null;

  const slots: HandoffSlotGeom[] = [];
  for (let i = HANDOFF_SLOT_LO; i <= HANDOFF_SLOT_HI; i++) {
    const slot = slotEls[i] as HTMLElement;
    const num = slot.querySelector(".day-rail__num") as HTMLElement | null;
    if (!num) return null;
    const r = num.getBoundingClientRect();
    const cs = getComputedStyle(num);
    const fontPx = parseFloat(cs.fontSize) || 24;
    // During handoff chrome is opacity:0 — derive tier opacity from slot class.
    const far = slot.classList.contains("is-far");
    slots.push({
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
      fontPx,
      color: cs.color,
      opacity: far ? 0.55 : 1,
    });
  }

  const calloutEl = root.querySelector(
    ".day-rail__callout",
  ) as HTMLElement | null;
  if (!calloutEl) return null;
  const callR = calloutEl.getBoundingClientRect();

  const focusSlot = root.querySelector(
    ".day-rail__slot.is-focus",
  ) as HTMLElement | null;
  const monEl = focusSlot?.querySelector(
    ".day-rail__month",
  ) as HTMLElement | null;
  let month: HandoffGeometry["month"];
  if (monEl) {
    const m = monEl.getBoundingClientRect();
    month = { left: m.left, top: m.top, width: m.width, height: m.height };
  } else {
    const focusNum = focusSlot?.querySelector(
      ".day-rail__num",
    ) as HTMLElement | null;
    const fr = focusNum?.getBoundingClientRect();
    month = {
      left: fr ? fr.left + fr.width / 2 - 20 : callR.left,
      top: fr ? fr.bottom + 2 : callR.top + 40,
      width: 40,
      height: 14,
    };
  }

  return {
    slots,
    callout: {
      left: callR.left,
      top: callR.top,
      width: callR.width,
      height: callR.height,
    },
    month,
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

function jumpCornerIdle() {
  stopCornerSprings();
  if (yearSettleTimer) {
    clearTimeout(yearSettleTimer);
    yearSettleTimer = null;
  }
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
  if (yearSettleTimer) {
    clearTimeout(yearSettleTimer);
    yearSettleTimer = null;
  }
  poseCornerFromSettleStart();
  triXSpring.setTarget(0);
  triYSpring.setTarget(0);
  triRotSpring.setTarget(0);
  cornerSpringStop = runSpringFrameLoop(
    [triXSpring, triYSpring, triRotSpring],
    syncCornerFromSprings,
  );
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
    if (!smudgeOpenedCal && progress >= calCornerMotion.smudgeOpenAt) {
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
  if (yearSettleTimer) {
    clearTimeout(yearSettleTimer);
    yearSettleTimer = null;
  }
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

function onWheel(e: WheelEvent) {
  if (handoffActive.value || calendarOpen.value || cornerOpening.value) return;
  e.preventDefault();
  e.stopPropagation();
  railRecenter.cancel();
  engageDayPick();
  // Seamless: continuous fractional days (not threshold ticks).
  const now = performance.now();
  nudgeDayBrowse(e.deltaY / WHEEL_PX_PER_DAY);
  railVelocity.note(dayBrowseProgress.value, now);
  const gap = lastWheelAt === 0 ? 81 : now - lastWheelAt;
  lastWheelAt = now;
  pickCoast.fling(gap > 80 ? 0 : railVelocity.velocity(now));
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  if (handoffActive.value || calendarOpen.value || cornerOpening.value) return;
  const t = e.target as HTMLElement | null;
  if (t?.closest(".day-rail__cal-corner")) return;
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
  // Drag down → earlier days (negative progress), matching prior tick direction.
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

function distClass(offset: number): string {
  const a = Math.abs(offset);
  if (a === 0) return "is-focus";
  if (a === 1) return "is-near";
  if (a === 2) return "is-mid";
  return "is-far";
}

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
  if (prefersReducedMotion()) {
    jumpCornerIdle();
    return;
  }
  loadInArmed.value = true;
  poseCornerFromSettleStart();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      loadInPlay.value = true;
    });
  });
  loadInTimer = setTimeout(() => {
    loadInArmed.value = false;
    loadInPlay.value = false;
    loadInTimer = null;
    playCornerSettle();
  }, railLoadIn.cleanupMs);
});

onUnmounted(() => {
  pickCoast.dispose();
  railRecenter.dispose();
  stopCornerSprings();
  clearOpenTimers();
  if (yearSettleTimer) {
    clearTimeout(yearSettleTimer);
    yearSettleTimer = null;
  }
  if (handoffSettleTimer) {
    clearTimeout(handoffSettleTimer);
    handoffSettleTimer = null;
  }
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
      'day-rail--handoff': handoffActive,
      'day-rail--handoff-settle': handoffSettling,
      'day-rail--load-in': loadInArmed,
      'day-rail--load-in-play': loadInPlay,
    }"
    :style="railRootStyle"
    role="navigation"
    aria-label="Day rail"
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
            v-for="day in days"
            :key="day.iso"
            class="day-rail__slot"
            :class="distClass(day.offset)"
            :style="{ '--rail-slot-i': day.offset + RAIL_RADIUS }"
          >
            <button
              type="button"
              class="day-rail__day"
              :aria-current="day.offset === 0 ? 'date' : undefined"
              :aria-label="day.iso"
              @click.stop="onSelect(day.iso)"
            >
              <!-- Wrap sizes to numeral only so glyph centre = slot mid = noon (T12 follow-up). -->
              <span class="day-rail__num-wrap">
                <span class="day-rail__num">{{
                  String(day.dayNum).padStart(2, "0")
                }}</span>
                <span v-if="day.monthLabel" class="day-rail__month">{{
                  day.monthLabel
                }}</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- Full-rail mid = canvas noon (full-height rail; no footer Cal). -->
    <div class="day-rail__centre" aria-hidden="true">
      <div class="day-rail__callout">{{ focusWeekday }}</div>
      <div class="day-rail__marker" />
    </div>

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
      <span
        class="day-rail__cal-corner-year"
        :style="cornerYearStyle"
        aria-hidden="true"
        >{{ focusYear }}</span
      >
    </button>

    <MonthSpiralPicker
      v-model:open="calendarOpen"
      :anchor-date="focusedDate"
      :measure-handoff="measureHandoffGeometry"
      @handoff-start="onHandoffStart"
      @select="onSpiralSelect"
    />
  </nav>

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

/* Part 3: hide live chrome while flying overlay owns the pose (layout kept).
   !important + visibility beat focus/far opacity rules; no 0.12s opacity leak. */
.day-rail--handoff .day-rail__track {
  pointer-events: none;
}

.day-rail--handoff .day-rail__num,
.day-rail--handoff .day-rail__month,
.day-rail--handoff .day-rail__callout,
.day-rail--handoff .day-rail__cal-corner {
  opacity: 0 !important;
  visibility: hidden;
  transition: none;
}

/* D: pop chrome in at full opacity (no 0.12s opacity ease under fly teardown). */
.day-rail--handoff-settle .day-rail__num,
.day-rail--handoff-settle .day-rail__month,
.day-rail--handoff-settle .day-rail__callout {
  transition: none !important;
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
}

.day-rail__slot {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: calc(100% / var(--day-rail-slot-count, 9));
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

/** Numeral-sized box; month hangs below without shifting glyph centre. */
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
  /* Opacity omitted — handoff exit must not ease 0→1 (white flash). */
  transition: font-size 0.12s ease, color 0.12s ease;
}

.day-rail__month {
  position: absolute;
  left: 50%;
  top: 100%;
  transform: translateX(-50%);
  margin-top: 2px;
  font-size: 10px;
  font-weight: 500;
  letter-spacing: 0.02em;
  text-transform: uppercase;
  line-height: 1;
  opacity: 0.75;
  white-space: nowrap;
  pointer-events: none;
}

.day-rail__slot.is-focus .day-rail__num {
  font-size: clamp(2.5rem, 6vh, 4rem);
  font-weight: 700;
  color: var(--day-rail-num-focus);
}

.day-rail__slot.is-focus .day-rail__month {
  font-size: 11px;
  opacity: 0.9;
  color: var(--day-rail-num);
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

/*
 * T09 TO-BE: continuous rect + full-height right triangle (no pill/radius).
 * Tip peeks ~12px into white rail; body hangs into blue canvas.
 */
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

.day-rail__marker {
  display: none;
}

/*
 * T13: year-corner Cal entry — right triangle, bottom-right of rail.
 * Hit = exact clip-path polygon; may overlay 7th day numeral.
 */
.day-rail__cal-corner {
  --cal-corner-size: min(52%, 100px);
  position: absolute;
  right: 0;
  bottom: 0;
  z-index: 6;
  width: var(--cal-corner-size);
  height: var(--cal-corner-size);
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
  background: var(--cal-corner);
  pointer-events: none;
}

.day-rail__cal-corner-year {
  position: absolute;
  /* Bias toward hypotenuse so last two digits stay in-triangle; first may clip left. */
  left: 58%;
  top: 75%;
  font-size: 28px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
  line-height: 1;
  white-space: nowrap;
  color: var(--color-text);
  pointer-events: none;
  will-change: transform, opacity;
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

.day-rail--load-in .day-rail__cal-corner {
  visibility: hidden;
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

  .day-rail--load-in .day-rail__cal-corner {
    visibility: visible !important;
  }
}

/* Settings “Reduce motion”. */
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

:global(html.reduce-motion) .day-rail--load-in .day-rail__cal-corner {
  visibility: visible !important;
}
</style>

<style>
/* Teleported smudge — unscoped. Below Cal (z 80). */
.cal-corner-smudge {
  position: fixed;
  z-index: 75;
  border-radius: 50%;
  background: var(--cal-corner);
  transform: translate(-50%, -50%);
  pointer-events: none;
  will-change: width, height, opacity;
}
</style>
