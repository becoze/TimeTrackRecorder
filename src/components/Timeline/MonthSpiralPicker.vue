<script setup lang="ts">
import {
  computed,
  nextTick,
  onUnmounted,
  ref,
  watch,
} from "vue";
import {
  COAST_RATE_PICKER,
  VelocityTracker,
  clampSpeed,
  integrateCoast,
} from "../../lib/timeline/inertialCoast";
import {
  prefersReducedMotion,
  runSpringFrameLoop,
  SpringValue,
  SPRING_CARD,
} from "../../lib/timeline/spring";
import {
  DAY_RADIUS,
  dayHelixOriginY,
  dayIndexFromIso,
  daySpiralMetrics,
  dayWindowSpanPx,
  isoFromDayIndex,
  monthExpandPushY,
  monthIndexFromIso,
  seedDayIndexForMonth,
  spiralDragDelta,
  spiralMetrics,
  spiralWheelDelta,
  visibleDayCards,
  visibleSpiralCards,
  yearChromeLayout,
} from "../../lib/timeline/spiralLayout";
import {
  formatWeekdayShort,
  parseLocalDate,
} from "../../lib/timeline/timeMath";
import { registerCalBack } from "../../lib/desktop/homeBack";
import { railMonth } from "../../lib/timeline/railSlots";
import {
  calloutFrame,
  calloutPath,
  dropFrame,
  monthFrame,
  monthPath,
  slideFrame,
  stepDone,
  stepEase,
  type HandoffStep,
} from "../../lib/timeline/monthHandoff";
import { useRightClickExit } from "../../composables/useRightClickExit";

const { rightClickExit } = useRightClickExit();

type BrowsePhase = "month" | "day" | "handoff";

export interface HandoffSlotGeom {
  cx: number;
  cy: number;
  fontPx: number;
  weight: string;
  color: string;
  opacity: number;
}

export interface HandoffGeometry {
  slots: HandoffSlotGeom[];
  callout: { left: number; top: number; width: number; height: number };
  /** The month above the focused day and the station beside it. */
  month: { left: number; top: number; width: number; height: number };
  station: { left: number; top: number; width: number; height: number } | null;
}

const props = defineProps<{
  open: boolean;
  /** Timeline focused date YYYY-MM-DD — seeds month progress on open. */
  anchorDate: string;
  /** Measure live DayRail after jump-first CommitPrep. */
  measureHandoff: () => HandoffGeometry | null;
}>();

const emit = defineEmits<{
  "update:open": [value: boolean];
  "handoff-start": [iso: string];
  select: [iso: string];
}>();

const rootEl = ref<HTMLElement | null>(null);
const stageEl = ref<HTMLElement | null>(null);
const handoffLayerEl = ref<HTMLElement | null>(null);
const browsePhase = ref<BrowsePhase>("month");
const progressDisplay = ref(0);
const dayProgressDisplay = ref(0);
const expandDisplay = ref(0);
const pickerH = ref(600);

const monthSpring = new SpringValue(0, SPRING_CARD);
const daySpring = new SpringValue(0, SPRING_CARD);
const expandSpring = new SpringValue(0, SPRING_CARD);
let stopLoop: (() => void) | null = null;
let dragging = false;
let dragPointerId: number | null = null;
let moved = false;
/** Accumulated |dx|+|dy| so tiny jitter does not count as a drag. */
let dragAccum = 0;
const DRAG_THRESHOLD_PX = 6;
const SPIRAL_SPEED_CAP = 0.05;
const SPIRAL_STOP_SPEED = 0.00025;
const spiralVelocity = new VelocityTracker();
let spiralCoastV = 0;
let spiralCoastRaf = 0;
let spiralCoastLast = 0;
let lastSpiralWheel = 0;
let interruptedCoast = false;

/** Click target captured on pointerdown (cleared if drag exceeds threshold). */
type ClickTarget =
  | { kind: "month"; monthIndex: number }
  | { kind: "day"; dayIndex: number }
  | { kind: "empty" };
let pendingClick: ClickTarget | null = null;

/** After month spring rests → enter DayBrowse (T08). */
let pendingConfirmMonth: number | null = null;
/** After expand collapse rests → run next step (e.g. settle+confirm). */
let pendingAfterExpandExit: (() => void) | null = null;

type FlyItem = {
  el: HTMLElement;
  x0: number;
  y0: number;
  font0: number;
  x1: number;
  y1: number;
  font1: number;
  dist: number;
  opacity0: number;
  opacity1: number;
};

let handoffStep: HandoffStep | null = null;
let handoffT0 = 0;
let handoffIso: string | null = null;
let flyItems: FlyItem[] = [];
let flyCallout: HTMLElement | null = null;
let flyMonth: HTMLElement | null = null;
let flyStation: HTMLElement | null = null;
let handoffRaf: number | null = null;
/** Prevent double close during double-rAF wait in finishHandoff. */
let handoffFinishing = false;

const metrics = computed(() => spiralMetrics(pickerH.value));
const dayMetrics = computed(() => daySpiralMetrics(metrics.value));

const pushAfterMonth = computed(() => {
  if (
    browsePhase.value === "day" ||
    browsePhase.value === "handoff" ||
    expandDisplay.value > 0.02
  ) {
    return monthIndexFromIso(isoFromDayIndex(dayProgressDisplay.value));
  }
  return Math.round(progressDisplay.value);
});

/** Day-window focus Y before centering (under the month card). */
const dayWindowOriginY = computed(() =>
  dayHelixOriginY(expandDisplay.value, dayMetrics.value.slotY),
);

/**
 * Shift the whole helix up as DayBrowse opens so the focused day sits at
 * screen centre (smooth — driven by the same expand spring).
 */
const contentOffsetY = computed(() => -dayWindowOriginY.value);

const cards = computed(() => {
  const list = visibleSpiralCards(
    progressDisplay.value,
    undefined,
    metrics.value,
  );
  const span = dayWindowSpanPx(dayMetrics.value);
  const after = pushAfterMonth.value;
  const t = expandDisplay.value;
  const oy = contentOffsetY.value;
  return list.map((c) => {
    const push = monthExpandPushY(c.monthIndex, after, t, span);
    if (push === 0 && oy === 0) return c;
    return {
      ...c,
      style: { ...c.style, y: c.style.y + push + oy },
    };
  });
});

const dayCards = computed(() => {
  if (browsePhase.value === "handoff") return [];
  // Avoid invisible day hit-targets during month browse (T08 empty-click).
  if (browsePhase.value === "month" && expandDisplay.value < 0.02) return [];
  const list = visibleDayCards(
    dayProgressDisplay.value,
    undefined,
    dayMetrics.value,
    {
      expandT: expandDisplay.value,
      originY: dayWindowOriginY.value,
    },
  );
  const oy = contentOffsetY.value;
  if (oy === 0) return list;
  return list.map((d) => ({
    ...d,
    style: { ...d.style, y: d.style.y + oy },
  }));
});

const chrome = computed(() => {
  const base = yearChromeLayout(progressDisplay.value, pickerH.value, {
    slotPx: metrics.value.slotY,
  });
  const oy = contentOffsetY.value;
  if (oy === 0 || pickerH.value <= 0) return base;
  const dPct = (oy / pickerH.value) * 100;
  return {
    labels: base.labels.map((l) => ({
      ...l,
      topPercent: l.topPercent + dPct,
    })),
    dividers: base.dividers.map((d) => ({
      ...d,
      topPercent: d.topPercent + dPct,
    })),
  };
});

function close() {
  if (browsePhase.value === "handoff") {
    void finishHandoff();
    return;
  }
  emit("update:open", false);
}

/** T11 right-click: DayBrowse → month; month → close. Returns true if peeled. */
function exitOneLevel(): boolean {
  if (!props.open) return false;
  if (browsePhase.value === "handoff") {
    void finishHandoff();
    return true;
  }
  cancelPendingClickSelect();
  if (browsePhase.value === "day" || expandSpring.target > 0.5) {
    exitDayBrowse();
    return true;
  }
  close();
  return true;
}

function resetDayBrowse() {
  browsePhase.value = "month";
  expandSpring.jump(0);
  expandDisplay.value = 0;
}

function spiralProgress(): number {
  return browsePhase.value === "day" ? daySpring.value : monthSpring.value;
}

function stopSpiralCoast() {
  if (spiralCoastRaf) cancelAnimationFrame(spiralCoastRaf);
  spiralCoastRaf = 0;
  spiralCoastV = 0;
}

function applySpiralDelta(delta: number): boolean {
  const before = spiralProgress();
  if (browsePhase.value === "day") nudgeDay(delta);
  else nudgeMonth(delta);
  return Math.abs(spiralProgress() - before) > 1e-8;
}

function spiralCoastFrame(now: number) {
  spiralCoastRaf = 0;
  if (browsePhase.value === "handoff") {
    spiralCoastV = 0;
    return;
  }
  const dt = spiralCoastLast === 0 ? 16 : now - spiralCoastLast;
  spiralCoastLast = now;
  const step = integrateCoast(spiralCoastV, COAST_RATE_PICKER, dt);
  spiralCoastV = step.velocity;
  const moved = applySpiralDelta(step.delta);
  if (!moved || Math.abs(spiralCoastV) < SPIRAL_STOP_SPEED) {
    spiralCoastV = 0;
    settleToNearest();
    return;
  }
  spiralCoastRaf = requestAnimationFrame(spiralCoastFrame);
}

function beginSpiralCoast(speed: number) {
  stopSpiralCoast();
  if (browsePhase.value === "handoff") return;
  if (prefersReducedMotion() || Math.abs(speed) < SPIRAL_STOP_SPEED) {
    settleToNearest();
    return;
  }
  stopAnimLoop();
  spiralCoastV = clampSpeed(speed, SPIRAL_SPEED_CAP);
  spiralCoastLast = performance.now();
  spiralCoastRaf = requestAnimationFrame(spiralCoastFrame);
}

function measure() {
  const el = stageEl.value;
  if (el) pickerH.value = el.clientHeight || 600;
}

let resizeObs: ResizeObserver | null = null;

function attachResize() {
  detachResize();
  const el = stageEl.value;
  if (!el || typeof ResizeObserver === "undefined") return;
  resizeObs = new ResizeObserver(() => measure());
  resizeObs.observe(el);
}

function detachResize() {
  if (resizeObs) {
    resizeObs.disconnect();
    resizeObs = null;
  }
}

function syncDisplay() {
  progressDisplay.value = monthSpring.value;
  dayProgressDisplay.value = daySpring.value;
  expandDisplay.value = expandSpring.value;
  if (
    browsePhase.value === "month" &&
    expandSpring.target === 0 &&
    expandSpring.atRest &&
    expandSpring.value < 0.02
  ) {
    expandDisplay.value = 0;
  }
}

function ensureLoop() {
  if (stopLoop) return;
  stopLoop = runSpringFrameLoop(
    [monthSpring, daySpring, expandSpring],
    () => {
      syncDisplay();
      maybeRunPendingAfterMotion();
    },
  );
}

/** Restart after a spring may have gone idle mid-callback (T08 settle→confirm). */
function restartLoop() {
  stopAnimLoop();
  ensureLoop();
}

function cancelPendingClickSelect() {
  pendingConfirmMonth = null;
  pendingAfterExpandExit = null;
}

function maybeRunPendingAfterMotion() {
  if (
    pendingAfterExpandExit &&
    expandSpring.atRest &&
    expandSpring.value < 0.05
  ) {
    const next = pendingAfterExpandExit;
    pendingAfterExpandExit = null;
    next();
    restartLoop();
    return;
  }
  if (
    pendingConfirmMonth != null &&
    monthSpring.atRest &&
    Math.abs(monthSpring.value - pendingConfirmMonth) < 0.35
  ) {
    pendingConfirmMonth = null;
    enterDayBrowse();
    restartLoop();
  }
}

function stopAnimLoop() {
  if (stopLoop) {
    stopLoop();
    stopLoop = null;
  }
}

function stopHandoffLoop() {
  if (handoffRaf != null) {
    cancelAnimationFrame(handoffRaf);
    handoffRaf = null;
  }
}

function ensureHandoffLoop() {
  if (handoffRaf != null) return;
  const tick = (now: number) => {
    handoffRaf = null;
    if (browsePhase.value !== "handoff") return;
    updateHandoff(now);
    if (browsePhase.value === "handoff") {
      handoffRaf = requestAnimationFrame(tick);
    }
  };
  handoffRaf = requestAnimationFrame(tick);
}

function clearFlyLayer() {
  flyItems = [];
  flyCallout = null;
  flyMonth = null;
  flyStation = null;
  const layer = handoffLayerEl.value;
  if (layer) layer.innerHTML = "";
}

/** Cross-month: month deck follows the day we’re settling to (use target, not mid-flight value). */
function syncMonthToFocusedDay(dayProgress?: number) {
  const p = dayProgress ?? daySpring.target;
  const mi = monthIndexFromIso(isoFromDayIndex(p));
  if (
    Math.abs(monthSpring.target - mi) < 0.001 &&
    Math.abs(monthSpring.value - mi) < 0.02
  ) {
    return;
  }
  if (prefersReducedMotion()) {
    monthSpring.jump(mi);
  } else {
    monthSpring.setTarget(mi);
  }
  ensureLoop();
}

function settleToNearest() {
  if (browsePhase.value === "handoff") return;
  if (browsePhase.value === "day") {
    const dayTarget = Math.round(daySpring.value);
    if (prefersReducedMotion()) {
      daySpring.jump(dayTarget);
      syncMonthToFocusedDay(dayTarget);
      syncDisplay();
      return;
    }
    daySpring.setTarget(dayTarget);
    syncMonthToFocusedDay(dayTarget);
    ensureLoop();
    return;
  }
  const target = Math.round(monthSpring.value);
  if (prefersReducedMotion()) {
    monthSpring.jump(target);
    syncDisplay();
    return;
  }
  monthSpring.setTarget(target);
  ensureLoop();
}

/** T08: settle month spring to index, then enter DayBrowse when at rest. */
function settleMonthThenConfirm(monthIndex: number) {
  pendingAfterExpandExit = null;
  if (prefersReducedMotion()) {
    pendingConfirmMonth = null;
    monthSpring.jump(monthIndex);
    syncDisplay();
    enterDayBrowse();
    return;
  }
  pendingConfirmMonth = monthIndex;
  monthSpring.setTarget(monthIndex);
  restartLoop();
  maybeRunPendingAfterMotion();
}

function settleDayTo(dayIndex: number) {
  cancelPendingClickSelect();
  if (prefersReducedMotion()) {
    daySpring.jump(dayIndex);
    syncMonthToFocusedDay(dayIndex);
    syncDisplay();
    return;
  }
  daySpring.setTarget(dayIndex);
  syncMonthToFocusedDay(dayIndex);
  restartLoop();
}

function exitDayBrowseThen(next: () => void) {
  browsePhase.value = "month";
  if (prefersReducedMotion()) {
    expandSpring.jump(0);
    expandDisplay.value = 0;
    syncDisplay();
    next();
    return;
  }
  pendingConfirmMonth = null;
  pendingAfterExpandExit = next;
  expandSpring.setTarget(0);
  restartLoop();
  maybeRunPendingAfterMotion();
}

function handleMonthClick(monthIndex: number) {
  if (browsePhase.value === "handoff") return;

  if (browsePhase.value === "day") {
    const focused = Math.round(monthSpring.value);
    if (monthIndex === focused) return;
    exitDayBrowseThen(() => settleMonthThenConfirm(monthIndex));
    return;
  }

  // month browse
  if (Math.abs(monthSpring.value - monthIndex) < 0.5) {
    cancelPendingClickSelect();
    enterDayBrowse();
    return;
  }
  settleMonthThenConfirm(monthIndex);
}

function handleDayClick(dayIndex: number) {
  if (browsePhase.value !== "day") return;
  if (Math.abs(daySpring.value - dayIndex) < 0.5) {
    void startHandoff();
    return;
  }
  settleDayTo(dayIndex);
}

/** T11 follow-up: empty left-click is inert on Desktop (exit = right-click / Esc). */
function onContextMenu(e: MouseEvent) {
  if (!rightClickExit.value) return;
  e.preventDefault();
  e.stopPropagation();
  exitOneLevel();
}

function nudgeMonth(delta: number) {
  cancelPendingClickSelect();
  if (prefersReducedMotion()) {
    monthSpring.jump(monthSpring.value + delta);
    syncDisplay();
    return;
  }
  monthSpring.jump(monthSpring.value + delta);
  monthSpring.setTarget(monthSpring.value);
  syncDisplay();
}

function nudgeDay(delta: number) {
  cancelPendingClickSelect();
  if (prefersReducedMotion()) {
    daySpring.jump(daySpring.value + delta);
    syncMonthToFocusedDay();
    syncDisplay();
    return;
  }
  daySpring.jump(daySpring.value + delta);
  daySpring.setTarget(daySpring.value);
  syncMonthToFocusedDay();
  syncDisplay();
}

function dragScale(): number {
  return browsePhase.value === "day"
    ? dayMetrics.value.slotY
    : metrics.value.slotY;
}

function onWheel(e: WheelEvent) {
  if (browsePhase.value === "handoff") return;
  e.preventDefault();
  e.stopPropagation();
  stopAnimLoop();
  stopSpiralCoast();
  const delta = spiralWheelDelta(e.deltaY, dragScale());
  if (browsePhase.value === "day") nudgeDay(delta);
  else nudgeMonth(delta);
  const now = performance.now();
  spiralVelocity.note(spiralProgress(), now);
  const gap = lastSpiralWheel === 0 ? 81 : now - lastSpiralWheel;
  lastSpiralWheel = now;
  beginSpiralCoast(gap > 80 ? 0 : spiralVelocity.velocity(now));
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  if (browsePhase.value === "handoff") return;
  const t = e.target as HTMLElement | null;
  interruptedCoast = spiralCoastRaf !== 0;
  stopSpiralCoast();
  spiralVelocity.clear();
  lastSpiralWheel = 0;
  dragging = true;
  moved = false;
  dragAccum = 0;
  cancelPendingClickSelect();

  const card = t?.closest(".msp__card") as HTMLElement | null;
  const day = t?.closest(".msp__day") as HTMLElement | null;
  if (card?.dataset.monthIndex != null) {
    const monthIndex = Number(card.dataset.monthIndex);
    pendingClick = Number.isFinite(monthIndex)
      ? { kind: "month", monthIndex }
      : { kind: "empty" };
  } else if (day?.dataset.dayIndex != null) {
    const dayIndex = Number(day.dataset.dayIndex);
    pendingClick = Number.isFinite(dayIndex)
      ? { kind: "day", dayIndex }
      : { kind: "empty" };
  } else {
    pendingClick = { kind: "empty" };
  }

  dragPointerId = e.pointerId;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  stopAnimLoop();
}

function onPointerMove(e: PointerEvent) {
  if (!dragging || e.pointerId !== dragPointerId) return;
  if (browsePhase.value === "handoff") return;
  dragAccum += Math.abs(e.movementX) + Math.abs(e.movementY);
  if (dragAccum <= DRAG_THRESHOLD_PX) return;
  moved = true;
  pendingClick = null;
  const delta = spiralDragDelta(e.movementX, e.movementY, dragScale());
  if (browsePhase.value === "day") nudgeDay(delta);
  else nudgeMonth(delta);
  spiralVelocity.note(spiralProgress());
}

function onPointerUp(e: PointerEvent) {
  if (e.pointerId !== dragPointerId) return;
  const target = !moved ? pendingClick : null;
  dragging = false;
  dragPointerId = null;
  pendingClick = null;
  try {
    (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
  } catch {
    /* already released */
  }
  if (browsePhase.value === "handoff") return;

  if (target?.kind === "month") {
    interruptedCoast = false;
    handleMonthClick(target.monthIndex);
    return;
  }
  if (target?.kind === "day") {
    interruptedCoast = false;
    handleDayClick(target.dayIndex);
    return;
  }
  // Empty left-click: no-op (Desktop), unless it interrupted a glide.
  if (target?.kind === "empty") {
    if (interruptedCoast) settleToNearest();
    interruptedCoast = false;
    return;
  }
  interruptedCoast = false;
  const speed = prefersReducedMotion() ? 0 : spiralVelocity.velocity();
  spiralVelocity.clear();
  beginSpiralCoast(speed);
}

function enterDayBrowse() {
  pendingConfirmMonth = null;
  const focusedMonth = Math.round(monthSpring.value);
  const seed = seedDayIndexForMonth(focusedMonth, props.anchorDate);
  daySpring.jump(seed);
  dayProgressDisplay.value = seed;
  browsePhase.value = "day";
  if (prefersReducedMotion()) {
    expandSpring.jump(1);
    expandDisplay.value = 1;
    syncMonthToFocusedDay();
    syncDisplay();
    return;
  }
  expandSpring.setTarget(1);
  syncMonthToFocusedDay();
  restartLoop();
}

function exitDayBrowse() {
  pendingConfirmMonth = null;
  pendingAfterExpandExit = null;
  browsePhase.value = "month";
  if (prefersReducedMotion()) {
    expandSpring.jump(0);
    expandDisplay.value = 0;
    syncDisplay();
    return;
  }
  expandSpring.setTarget(0);
  restartLoop();
}

function onCardClick(e: MouseEvent) {
  // Primary path is pointerup (capture). Suppress native click side-effects.
  e.preventDefault();
  e.stopPropagation();
}

function onDayClick(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
}

function captureDaySources(centre: number): Map<
  number,
  { cx: number; cy: number; fontPx: number; label: string }
> {
  const map = new Map<
    number,
    { cx: number; cy: number; fontPx: number; label: string }
  >();
  const root = stageEl.value;
  if (!root) return map;
  root.querySelectorAll(".msp__day").forEach((node) => {
    const el = node as HTMLElement;
    const di = Number(el.dataset.dayIndex);
    if (Number.isNaN(di)) return;
    const r = el.getBoundingClientRect();
    const fontPx = parseFloat(getComputedStyle(el).fontSize) || 24;
    map.set(di, {
      cx: r.left + r.width / 2,
      cy: r.top + r.height / 2,
      fontPx,
      label: el.textContent?.trim() || String(parseLocalDate(isoFromDayIndex(di)).getDate()),
    });
  });
  // Fill any missing slots from maths (off-screen neighbours)
  for (let i = centre - DAY_RADIUS; i <= centre + DAY_RADIUS; i++) {
    if (map.has(i)) continue;
    map.set(i, {
      cx: window.innerWidth / 2,
      cy: window.innerHeight / 2,
      fontPx: 24,
      label: String(parseLocalDate(isoFromDayIndex(i)).getDate()),
    });
  }
  return map;
}

function buildFlyLayer(
  sources: Map<
    number,
    { cx: number; cy: number; fontPx: number; label: string }
  >,
  geom: HandoffGeometry,
  centre: number,
  iso: string,
) {
  const layer = handoffLayerEl.value;
  if (!layer) return;
  layer.innerHTML = "";
  flyItems = [];

  let slotI = 0;
  for (let di = centre - DAY_RADIUS; di <= centre + DAY_RADIUS; di++) {
    const src = sources.get(di)!;
    const target = geom.slots[slotI];
    const dist = Math.abs(slotI - DAY_RADIUS);
    const fly = document.createElement("div");
    fly.className = "msp__fly-day" + (di === centre ? " is-focus" : "");
    fly.textContent = src.label;
    fly.style.left = `${src.cx}px`;
    fly.style.top = `${src.cy}px`;
    fly.style.fontSize = `${src.fontPx}px`;
    fly.style.fontWeight = target.weight;
    // Match live DayRail computed color/opacity (T12 P3).
    fly.style.color = target.color;
    fly.style.opacity = String(target.opacity);
    layer.appendChild(fly);
    flyItems.push({
      el: fly,
      x0: src.cx,
      y0: src.cy,
      font0: src.fontPx,
      x1: target.cx,
      y1: target.cy,
      font1: target.fontPx,
      dist,
      opacity0: target.opacity,
      opacity1: target.opacity,
    });
    slotI++;
  }

  flyCallout = document.createElement("div");
  flyCallout.className = "msp__fly-chrome msp__fly-callout";
  flyCallout.textContent = formatWeekdayShort(iso);
  layer.appendChild(flyCallout);

  flyMonth = document.createElement("div");
  flyMonth.className = "msp__fly-chrome msp__fly-month";
  flyMonth.textContent = railMonth(iso);
  layer.appendChild(flyMonth);

  flyStation = document.createElement("div");
  flyStation.className = "msp__fly-chrome msp__fly-station";
  layer.appendChild(flyStation);
}

function placeFlyStation(station: HandoffGeometry["station"], opacity: number) {
  if (!flyStation || !station) return;
  flyStation.style.left = `${station.left}px`;
  flyStation.style.top = `${station.top}px`;
  flyStation.style.width = `${station.width}px`;
  flyStation.style.height = `${station.height}px`;
  flyStation.style.opacity = String(opacity);
}

async function startHandoff() {
  if (browsePhase.value !== "day") return;

  const dayTarget = Math.round(daySpring.value);
  daySpring.jump(dayTarget);
  const mi = monthIndexFromIso(isoFromDayIndex(dayTarget));
  monthSpring.jump(mi);
  expandSpring.jump(1);
  expandDisplay.value = 1;
  syncDisplay();

  const iso = isoFromDayIndex(dayTarget);
  handoffIso = iso;

  await nextTick();
  const sources = captureDaySources(dayTarget);

  browsePhase.value = "handoff";
  stopAnimLoop();

  if (prefersReducedMotion()) {
    emit("handoff-start", iso);
    await nextTick();
    await nextTick();
    void finishHandoff();
    return;
  }

  emit("handoff-start", iso);
  await nextTick();
  await nextTick();

  const geom = props.measureHandoff();
  if (!geom || geom.slots.length < 7) {
    void finishHandoff();
    return;
  }

  buildFlyLayer(sources, geom, dayTarget, iso);
  handoffStep = "prep";
  handoffT0 = performance.now();
  ensureHandoffLoop();
}

async function finishHandoff() {
  if (handoffFinishing) return;
  handoffFinishing = true;
  stopHandoffLoop();
  handoffStep = null;
  // Keep fly at final pose; keep browsePhase === "handoff" (transparent)
  // until unmount. Clear fly only in watch(open) after teardown.
  const iso = handoffIso;
  handoffIso = null;
  if (iso) emit("select", iso); // unhide live rail under fly
  await nextTick();
  // Let rail paint at full opacity before measuring snap targets.
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
  snapFlyToLive();
  // A: let WebView paint timeline under fly before destroying overlay
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve());
    });
  });
  emit("update:open", false);
  handoffFinishing = false;
}

/** Snap fly days + chrome to live rail after unhide — kills land jump (T12 follow-up). */
function snapFlyToLive() {
  const geom = props.measureHandoff();
  if (!geom) return;
  const n = Math.min(flyItems.length, geom.slots.length);
  for (let i = 0; i < n; i++) {
    const it = flyItems[i];
    const slot = geom.slots[i];
    it.el.style.left = `${slot.cx}px`;
    it.el.style.top = `${slot.cy}px`;
    it.el.style.fontSize = `${slot.fontPx}px`;
    it.el.style.fontWeight = slot.weight;
    it.el.style.color = slot.color;
    it.el.style.opacity = String(slot.opacity);
    it.x1 = slot.cx;
    it.y1 = slot.cy;
    it.font1 = slot.fontPx;
  }
  const call = geom.callout;
  const mon = geom.month;
  if (flyCallout && call) {
    flyCallout.style.left = `${call.left}px`;
    flyCallout.style.top = `${call.top + call.height / 2}px`;
    flyCallout.style.opacity = "1";
  }
  if (flyMonth && mon) {
    flyMonth.style.left = `${mon.left + mon.width / 2}px`;
    flyMonth.style.top = `${mon.top + mon.height / 2}px`;
    flyMonth.style.opacity = "1";
  }
  placeFlyStation(geom.station, 1);
}

/** anim1 frame: the day labels slide across at their start height. */
function applySlide(u: number) {
  for (const it of flyItems) {
    const f = slideFrame(it, u);
    it.el.style.left = `${f.left}px`;
    it.el.style.top = `${f.top}px`;
  }
}

/** anim2 frame: the labels drop to their rail slots while resizing. */
function applyDrop(u: number) {
  for (const it of flyItems) {
    const f = dropFrame(it, u);
    it.el.style.left = `${f.left}px`;
    it.el.style.top = `${f.top}px`;
    it.el.style.fontSize = `${f.fontPx}px`;
    it.el.style.opacity = String(f.opacity);
  }
}

/** anim3 frame: the weekday slides in and the month rises, both fading in with the station. */
function applyChrome(u: number) {
  if (flyCallout) {
    const f = calloutFrame(
      {
        x0: Number(flyCallout.dataset.x0),
        x1: Number(flyCallout.dataset.x1),
        y1: Number(flyCallout.dataset.y1),
      },
      u,
    );
    flyCallout.style.left = `${f.left}px`;
    flyCallout.style.top = `${f.top}px`;
    flyCallout.style.opacity = String(f.opacity);
  }
  if (flyMonth) {
    const f = monthFrame(
      {
        x1: Number(flyMonth.dataset.x1),
        y0: Number(flyMonth.dataset.y0),
        y1: Number(flyMonth.dataset.y1),
      },
      u,
    );
    flyMonth.style.left = `${f.left}px`;
    flyMonth.style.top = `${f.top}px`;
    flyMonth.style.opacity = String(f.opacity);
  }
  if (flyStation) flyStation.style.opacity = String(u);
}

/** Before anim3: place the callout and month label at their start, hidden, aimed at the measured rail. */
function armChrome() {
  // Chrome targets from measured rail (hidden under transparent overlay)
  const geom = props.measureHandoff();
  const call = geom?.callout;
  const mon = geom?.month;
  if (flyCallout && call) {
    const p = calloutPath(call);
    flyCallout.dataset.x1 = String(p.x1);
    flyCallout.dataset.y1 = String(p.y1);
    flyCallout.dataset.x0 = String(p.x0);
    flyCallout.style.left = `${p.x0}px`;
    flyCallout.style.top = `${p.y1}px`;
    flyCallout.style.opacity = "0";
  }
  if (flyMonth && mon) {
    const p = monthPath(mon);
    flyMonth.dataset.x1 = String(p.x1);
    flyMonth.dataset.y1 = String(p.y1);
    flyMonth.dataset.y0 = String(p.y0);
    flyMonth.style.left = `${p.x1}px`;
    flyMonth.style.top = `${p.y0}px`;
    flyMonth.style.opacity = "0";
  }
  placeFlyStation(geom?.station ?? null, 0);
}

/** Land the step that just ended exactly on its targets, then start the next one. */
function endHandoffStep(step: HandoffStep, now: number) {
  switch (step) {
    case "prep":
      handoffStep = "anim1";
      break;
    case "anim1":
      for (const it of flyItems) {
        it.el.style.left = `${it.x1}px`;
        it.el.style.top = `${it.y0}px`;
      }
      handoffStep = "anim2";
      break;
    case "anim2":
      for (const it of flyItems) {
        it.el.style.left = `${it.x1}px`;
        it.el.style.top = `${it.y1}px`;
        it.el.style.fontSize = `${it.font1}px`;
        it.el.style.opacity = String(it.opacity1);
      }
      handoffStep = "anim3";
      handoffT0 = now;
      armChrome();
      return;
    case "anim3":
      void finishHandoff();
      return;
  }
  handoffT0 = now;
}

function updateHandoff(now: number) {
  if (browsePhase.value !== "handoff" || !handoffStep) return;
  const step = handoffStep;
  const elapsed = now - handoffT0;
  if (step === "anim1") applySlide(stepEase(step, elapsed));
  else if (step === "anim2") applyDrop(stepEase(step, elapsed));
  else if (step === "anim3") applyChrome(stepEase(step, elapsed));
  if (stepDone(step, elapsed)) endHandoffStep(step, now);
}

function onKey(e: KeyboardEvent) {
  if (!props.open) return;
  if (e.key !== "Escape") return;
  e.preventDefault();
  if (browsePhase.value === "handoff") {
    void finishHandoff();
    return;
  }
  cancelPendingClickSelect();
  if (browsePhase.value === "day" || expandSpring.target > 0.5) {
    exitDayBrowse();
    return;
  }
  close();
}

function onDocPointerDown(e: PointerEvent) {
  if (!props.open) return;
  if (browsePhase.value === "handoff") return;
  const root = rootEl.value;
  if (root && !root.contains(e.target as Node)) {
    cancelPendingClickSelect();
    close();
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      stopHandoffLoop();
      clearFlyLayer();
      handoffStep = null;
      handoffIso = null;
      handoffFinishing = false;
      resetDayBrowse();
      const idx = monthIndexFromIso(props.anchorDate);
      monthSpring.jump(idx);
      daySpring.jump(dayIndexFromIso(props.anchorDate));
      syncDisplay();
      await nextTick();
      measure();
      attachResize();
      document.addEventListener("keydown", onKey);
      document.addEventListener("pointerdown", onDocPointerDown, true);
      registerCalBack(exitOneLevel);
    } else {
      stopHandoffLoop();
      clearFlyLayer();
      handoffStep = null;
      handoffIso = null;
      handoffFinishing = false;
      resetDayBrowse();
      detachResize();
      stopSpiralCoast();
      stopAnimLoop();
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDocPointerDown, true);
      registerCalBack(null);
    }
  },
);

onUnmounted(() => {
  stopSpiralCoast();
  spiralVelocity.clear();
  stopHandoffLoop();
  clearFlyLayer();
  detachResize();
  stopAnimLoop();
  document.removeEventListener("keydown", onKey);
  document.removeEventListener("pointerdown", onDocPointerDown, true);
  registerCalBack(null);
});
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      ref="rootEl"
      class="msp"
      :class="{
        'msp--day': browsePhase === 'day',
        'msp--handoff': browsePhase === 'handoff',
      }"
      role="dialog"
      aria-modal="true"
      :aria-label="
        browsePhase === 'handoff'
          ? 'Committing day'
          : browsePhase === 'day'
            ? 'Select day'
            : 'Select month'
      "
      @contextmenu="onContextMenu"
    >
      <div
        ref="stageEl"
        class="msp__stage"
        @wheel="onWheel"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
      >
        <div class="msp__years" aria-hidden="true">
          <div
            v-for="lab in chrome.labels"
            :key="lab.year"
            class="msp__year"
            :style="{ top: `${lab.topPercent}%` }"
          >
            {{ lab.year }}
          </div>
        </div>

        <div
          v-for="div in chrome.dividers"
          :key="`d-${div.afterYear}`"
          class="msp__divider"
          :style="{ top: `${div.topPercent}%` }"
          aria-hidden="true"
        >
          <span class="msp__divider-arm msp__divider-arm--left" />
          <span class="msp__divider-arm msp__divider-arm--right" />
        </div>

        <div class="msp__spiral-wrap">
          <div class="msp__spiral">
            <button
              v-for="card in cards"
              :key="card.monthIndex"
              type="button"
              class="msp__card"
              :class="{ 'is-focus': Math.abs(card.relative) < 0.5 }"
              :data-month-index="card.monthIndex"
              :style="{
                transform: `translate3d(calc(-50% + ${card.style.x}px), calc(-50% + ${card.style.y}px), ${card.style.z}px) rotateY(${card.style.rotateY}deg) scale(${card.style.scale})`,
                opacity: card.style.opacity,
                zIndex: card.style.zIndex,
              }"
              :tabindex="
                browsePhase === 'month' && Math.abs(card.relative) < 0.5
                  ? 0
                  : -1
              "
              :aria-current="
                Math.abs(card.relative) < 0.5 ? 'date' : undefined
              "
              :aria-label="`${card.name} ${card.year}`"
              @click="onCardClick"
            >
              <span class="msp__mm">{{ card.mm }}</span>
              <span class="msp__name">{{ card.name }}</span>
            </button>

            <button
              v-for="day in dayCards"
              :key="day.dayIndex"
              type="button"
              class="msp__day"
              :class="{ 'is-focus': Math.abs(day.relative) < 0.5 }"
              :data-day-index="day.dayIndex"
              :style="{
                transform: `translate3d(calc(-50% + ${day.style.x}px), calc(-50% + ${day.style.y}px), ${day.style.z}px) rotateY(${day.style.rotateY}deg) scale(${day.style.scale})`,
                opacity: day.style.opacity,
                color: day.style.color,
                zIndex: day.style.zIndex,
              }"
              :tabindex="Math.abs(day.relative) < 0.5 ? 0 : -1"
              :aria-current="
                Math.abs(day.relative) < 0.5 ? 'date' : undefined
              "
              :aria-label="day.iso"
              @click="onDayClick"
            >
              {{ day.label }}
            </button>
          </div>
        </div>
      </div>

      <div
        ref="handoffLayerEl"
        class="msp__handoff-layer"
        aria-hidden="true"
      />
    </div>
  </Teleport>
</template>


<style scoped>
.msp {
  position: fixed;
  inset: 0;
  z-index: 80;
  background: var(--cal-surface);
  font-family: var(--font-sans);
  color: var(--color-text);
  user-select: none;
  touch-action: none;
}

.msp--handoff {
  background: transparent;
  pointer-events: none;
}

.msp__stage {
  position: absolute;
  inset: 0;
  overflow: hidden;
  cursor: grab;
}

.msp__stage:active {
  cursor: grabbing;
}

.msp--handoff .msp__stage {
  pointer-events: none;
  cursor: default;
}

.msp__years {
  position: absolute;
  left: 8px;
  top: 0;
  bottom: 0;
  width: 72px;
  pointer-events: none;
  z-index: 5;
  overflow: visible;
  transition: opacity 0.35s ease;
}

.msp--handoff .msp__years {
  opacity: 0;
}

.msp__year {
  position: absolute;
  left: 50%;
  /* Centre of glyph at top%; rotate so text reads bottom→top (CCW 90°) */
  transform: translate(-50%, -50%) rotate(-90deg);
  transform-origin: center center;
  font-size: clamp(28px, 5vw, 48px);
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--color-text);
  white-space: nowrap;
  line-height: 1;
}

.msp__divider {
  position: absolute;
  left: 0;
  right: 0;
  height: 0;
  z-index: 4;
  pointer-events: none;
  transition: opacity 0.35s ease;
}

.msp--handoff .msp__divider {
  opacity: 0;
}

/* Solid outer → frosted fade → clear gap around cards (see spiral-demo.html)
   =========--------  (~10% gap) | cards | (~10% gap)  --------========= */
.msp__divider-arm {
  display: block;
  position: absolute;
  height: 2px;
  margin-top: -1px;
  --line: var(--color-text);
}

.msp__divider-arm--left {
  left: 88px;
  /* helix @ 50%; half card = min(170px, 24vw); + ~10% clear */
  right: calc(50% + min(170px, 24vw) + 10%);
  background: var(--line);
}

.msp__divider-arm--right {
  right: 48px;
  left: calc(50% + min(170px, 24vw) + 10%);
  background: var(--line);
}

.msp__spiral-wrap {
  position: absolute;
  inset: 0;
  perspective: 900px;
  perspective-origin: 50% 50%;
  pointer-events: none;
}

.msp__spiral {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0;
  height: 0;
  transform-style: preserve-3d;
}

.msp__card {
  position: absolute;
  left: 0;
  top: 0;
  width: min(340px, 48vw);
  height: 78px;
  margin: 0;
  padding: 0 20px 0 34px;
  /* Chamfer top-left via clip-path */
  clip-path: polygon(22px 0, 100% 0, 100% 100%, 0 100%, 0 22px);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font: inherit;
  cursor: default;
  display: flex;
  align-items: center;
  justify-content: center;
  transform-style: preserve-3d;
  backface-visibility: hidden;
  pointer-events: auto;
  cursor: pointer;
  will-change: transform, opacity;
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
}

.msp__card.is-focus {
  border-color: var(--color-text);
  border-width: 2.5px;
  color: var(--color-text);
  font-weight: 700;
  pointer-events: auto;
  cursor: pointer;
  /* Belt-and-suspenders with style.zIndex — focus always on top */
  z-index: 1000 !important;
}

.msp--day .msp__card.is-focus {
  /* Let day numerals in the gap paint above the focus month border */
  z-index: 800 !important;
  /* Focused month is already confirmed — don’t steal day hits (T08) */
  pointer-events: none;
  cursor: default;
}

.msp--handoff .msp__card {
  opacity: 0 !important;
}

.msp__mm {
  position: absolute;
  left: 8px;
  top: 6px;
  font-size: var(--size-body);
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}

.msp__name {
  font-size: clamp(20px, 3vw, 28px);
  font-weight: inherit;
}

.msp__card.is-focus .msp__name {
  font-size: clamp(22px, 3.4vw, 32px);
}

/* Frameless day “cards” — same helix pose family, numeral only */
.msp__day {
  position: absolute;
  left: 0;
  top: 0;
  width: 64px;
  height: 52px;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--day-rail-num-muted);
  font: inherit;
  font-size: clamp(20px, 2.8vw, 28px);
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transform-style: preserve-3d;
  backface-visibility: hidden;
  pointer-events: auto;
  will-change: transform, opacity, color;
}

.msp__day.is-focus {
  color: var(--day-rail-num-focus);
  font-weight: 700;
  font-size: clamp(26px, 3.6vw, 36px);
  pointer-events: auto;
  cursor: pointer;
  z-index: 1100 !important;
}

.msp__handoff-layer {
  position: fixed;
  inset: 0;
  z-index: 85;
  pointer-events: none;
}

.msp__handoff-layer :deep(.msp__fly-day) {
  position: fixed;
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  font-family: var(--font-sans);
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: var(--day-rail-num);
  line-height: 1;
  text-align: center;
  transform: translate(-50%, -50%);
  will-change: left, top, font-size, color, opacity;
}

.msp__handoff-layer :deep(.msp__fly-day.is-focus) {
  color: var(--day-rail-num-focus);
  font-weight: var(--weight-rail-focus);
  letter-spacing: -0.025em;
}

.msp__handoff-layer :deep(.msp__fly-chrome) {
  position: fixed;
  pointer-events: none;
  opacity: 0;
  font-family: var(--font-sans);
}

.msp__handoff-layer :deep(.msp__fly-callout) {
  color: var(--color-mark);
  font-size: var(--size-label);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: var(--tracking-label);
  line-height: 1;
  transform: translateY(-50%);
}

.msp__handoff-layer :deep(.msp__fly-month) {
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  line-height: 1;
  color: var(--day-rail-num-focus);
  transform: translate(-50%, -50%);
}

.msp__handoff-layer :deep(.msp__fly-station) {
  background: var(--white);
  border: 4px solid var(--color-mark);
  border-radius: 50%;
}
</style>
