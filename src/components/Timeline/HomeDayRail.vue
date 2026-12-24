<script setup lang="ts">
// Home adds the month spiral to the shared rail. Both date labels open it in place.
import { computed, onUnmounted, reactive, ref, watch } from "vue";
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
import { calendarReveal } from "../../lib/motion/calendarReveal";
import { formatLocalDate } from "../../lib/timeline/timeMath";
import { dateRailSlots, RAIL_RADIUS, railTimeOffset } from "../../lib/timeline/railSlots";

const SLOT_COUNT = RAIL_RADIUS * 2 + 1;
const DAY_NOON = 12 * 60;

const viewport = useTimelineViewport();
const { focusedDate, jumpToDate, exitDayPick, dayPickActive } = viewport;
const { selectedId } = useActivities();
const { precisionBusy } = useCreateMethod();
const timeOffset = computed(() => railTimeOffset(focusedDate.value, currentTime.value));

const rail = ref<{ railEl: HTMLElement | null; cancelPickCoast: () => void } | null>(null);
const calendarOpen = ref(false);
const handoffActive = ref(false);
/** Brief window after handoff exit: kill opacity/font transitions on chrome. */
const handoffSettling = ref(false);
let handoffSettleTimer: ReturnType<typeof setTimeout> | null = null;

const smudge = reactive({ x: 0, y: 0, r: 0, opacity: 1 });
const smudgeActive = ref(false);
const radius = new SpringValue(0, calendarReveal.spring);
let stopExpansion: (() => void) | null = null;
let fadeFrame = 0;

const extraDays = computed(() => {
  if (dayPickActive.value) {
    const p = viewport.dayBrowseProgress.value;
    return Math.sign(p - Math.round(p));
  }
  const offset = viewport.railSlide.value;
  return Math.sign(offset) * Math.ceil(Math.abs(offset));
});
const slots = computed(() => dateRailSlots(focusedDate.value, extraDays.value));
const railClasses = computed(() => ({
  "day-rail--handoff": handoffActive.value,
  "day-rail--handoff-settle": handoffSettling.value,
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
  return handoffActive.value || calendarOpen.value || smudgeActive.value;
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
function onSpiralSelect() {
  // D: no opacity ease 0→1 when removing day-rail--handoff
  if (handoffSettleTimer) clearTimeout(handoffSettleTimer);
  handoffSettling.value = true;
  handoffActive.value = false;
  handoffSettleTimer = setTimeout(() => {
    handoffSettling.value = false;
    handoffSettleTimer = null;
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
  const callout = boxOf(root.querySelector(".is-focus .day-rail__callout"));
  const month = boxOf(root.querySelector(".is-focus .day-rail__stamp-label"));
  if (!callout || !month) return null;
  return {
    slots,
    callout,
    month,
    station: boxOf(root.querySelector(".day-rail__slot.is-focus .day-rail__station")),
  };
}

function fadeSmudge() {
  calendarOpen.value = true;
  const start = performance.now();
  function fade(now: number) {
    smudge.opacity = Math.max(0, 1 - (now - start) / calendarReveal.fadeMs);
    if (smudge.opacity > 0) {
      fadeFrame = requestAnimationFrame(fade);
    } else {
      smudgeActive.value = false;
      stopExpansion?.();
      fadeFrame = 0;
    }
  }
  fadeFrame = requestAnimationFrame(fade);
}

watch(viewport.calendarOrigin, (origin) => {
  if (!origin || railBlocked()) return;
  cancelPickCoast();
  if (dayPickActive.value) exitDayPick();
  if (prefersReducedMotion()) {
    calendarOpen.value = true;
    return;
  }

  const { x, y } = origin;
  const cover = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  Object.assign(smudge, { x, y, r: 0, opacity: 1 });
  smudgeActive.value = true;
  radius.jump(0);
  radius.setTarget(cover * calendarReveal.overshoot);
  stopExpansion = runSpringFrameLoop([radius], () => {
    smudge.r = radius.value;
    if (!fadeFrame && radius.value >= radius.target * calendarReveal.openAt) fadeSmudge();
  });
});

onUnmounted(() => {
  stopExpansion?.();
  cancelAnimationFrame(fadeFrame);
  if (handoffSettleTimer) clearTimeout(handoffSettleTimer);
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
    :jump-to="(iso) => jumpToDate(iso, DAY_NOON, 'slide')"
    @engage="calendarOpen = false"
    @open-calendar="viewport.openCalendar"
  >
    <template #overlay>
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
      class="calendar-reveal"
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
.day-rail--handoff :deep(.day-rail__callout) {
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

/* Cover Home from the activating label, below the calendar. */
.calendar-reveal {
  position: fixed;
  z-index: 75;
  border-radius: 50%;
  background: var(--cal-surface);
  transform: translate(-50%, -50%);
  pointer-events: none;
  will-change: width, height, opacity;
}
</style>
