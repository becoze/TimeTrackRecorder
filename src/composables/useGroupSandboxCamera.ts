import { computed, ref, type ComputedRef, type Ref } from "vue";
import {
  GROUP_DAY_NOON,
  GROUP_DAY_RAIL_RADIUS,
  GROUP_SPAN_DAYS,
} from "../lib/timeline/groupSpan";
import {
  clampZoom,
  dayHeightPx,
  MINUTES_PER_DAY,
  snapProgressToHour,
  ZOOM_STEP,
} from "../lib/timeline/timeMath";
import {
  createCameraScroll,
  prefersReducedMotion,
  runSpringFrameLoop,
  SPRING_CAMERA,
  SPRING_CARD,
  SpringValue,
} from "../lib/timeline/spring";

export {
  GROUP_DAY_NOON,
  GROUP_DAY_RAIL_RADIUS,
  GROUP_MAX_ABS_MIN,
  GROUP_SPAN_DAYS,
} from "../lib/timeline/groupSpan";

const SANDBOX_DEFAULT_ZOOM = 300;
const SANDBOX_MAX_ZOOM = 300;
const MIN_DAY_INDEX = 0;
const MAX_DAY_INDEX = GROUP_SPAN_DAYS - 1;
const AXIS_REVEAL_ZOOM_EPS = 0.75;

export interface GroupSandboxCamera {
  zoomPercent: Ref<number>;
  viewportHeight: Ref<number>;
  contentHeight: ComputedRef<number>;
  spacerPx: ComputedRef<number>;
  scrollTop: Ref<number>;
  scrollRequestId: Ref<number>;
  dayPickActive: Ref<boolean>;
  axisChromeVisible: Ref<boolean>;
  priorZoomPercent: Ref<number>;
  /** 0 = Day 1 … 6 = Day 7 (fractional while browsing). */
  dayBrowseProgress: Ref<number>;
  /** 1–7. */
  focusedDay: Ref<number>;
  yAtAbs: (abs: number, zoom?: number, vh?: number, spacer?: number) => number;
  absAtY: (contentY: number, zoom?: number, vh?: number, spacer?: number) => number;
  setZoom: (percent: number, anchorYInViewport?: number) => void;
  nudgeZoom: (deltaSteps: number, anchorYInViewport?: number) => void;
  setZoomUnclamped: (percent: number, anchorYInViewport?: number) => void;
  jumpToDay: (day: number, minutesInDay?: number) => void;
  /** Abort day-pick if needed, then centre the viewport on `abs` minutes. */
  jumpToAbs: (abs: number) => void;
  /** Same SPRING_CAMERA scroll as Home “Show on timeline”. */
  animateJumpToAbs: (abs: number) => void;
  syncFocusedDayFromScroll: () => void;
  setScrollTop: (top: number) => void;
  setViewportHeight: (h: number) => void;
  requestScrollTo: (top: number) => void;
  takePendingScroll: () => number | null;
  enterDayPick: (targetZoomPercent: number) => void;
  exitDayPick: (afterDay?: number) => void;
  /** Zoom back centred on the nearest hour under the current day-pick centre. */
  exitDayPickAtCentreHour: () => void;
  recenterFocusedDay: () => void;
  syncDayBrowseFromFocus: () => void;
  nudgeDayBrowse: (deltaDays: number) => void;
  settleDayBrowse: (onRest?: () => void) => void;
  /** Clear pick/zoom leftover; call on sandbox mount. */
  resetSession: () => void;
}

let singleton: GroupSandboxCamera | null = null;

function clampDayIndex(p: number): number {
  return Math.min(MAX_DAY_INDEX, Math.max(MIN_DAY_INDEX, p));
}

function dayFromIndex(p: number): number {
  return Math.round(clampDayIndex(p)) + 1;
}

function createCamera(): GroupSandboxCamera {
  const zoomPercent = ref(SANDBOX_DEFAULT_ZOOM);
  const scrollTop = ref(0);
  const viewportHeight = ref(600);
  const scrollRequestId = ref(0);
  const dayPickActive = ref(false);
  const axisChromeVisible = ref(true);
  const dayBrowseProgress = ref(0);
  const focusedDay = ref(1);
  const priorZoomPercent = ref(SANDBOX_DEFAULT_ZOOM);
  let pendingScrollTop: number | null = null;

  let zoomSpring: SpringValue | null = null;
  let stopZoomLoop: (() => void) | null = null;
  let browseSpring: SpringValue | null = null;
  let stopBrowseLoop: (() => void) | null = null;
  let exitAfterDay: number | null = null;
  let exitMinutes = GROUP_DAY_NOON;
  let exitingDayPick = false;

  function padPx(zoom = zoomPercent.value, vh = viewportHeight.value): number {
    return GROUP_DAY_RAIL_RADIUS * dayHeightPx(zoom, Math.max(1, vh));
  }

  const spacerPx = computed(() =>
    dayPickActive.value ? padPx() : Math.max(1, viewportHeight.value) / 2,
  );

  const contentHeight = computed(() => {
    const dayH = dayHeightPx(zoomPercent.value, viewportHeight.value);
    const tail = dayPickActive.value ? padPx() : 0;
    return spacerPx.value + GROUP_SPAN_DAYS * dayH + tail;
  });

  function yAtAbs(
    abs: number,
    zoom = zoomPercent.value,
    vh = viewportHeight.value,
    spacer = spacerPx.value,
  ): number {
    const dayH = dayHeightPx(zoom, Math.max(1, vh));
    return spacer + (abs / MINUTES_PER_DAY) * dayH;
  }

  function absAtY(
    contentY: number,
    zoom = zoomPercent.value,
    vh = viewportHeight.value,
    spacer = spacerPx.value,
  ): number {
    const dayH = dayHeightPx(zoom, Math.max(1, vh));
    if (dayH <= 0) return 0;
    return ((contentY - spacer) / dayH) * MINUTES_PER_DAY;
  }

  function maxScroll(): number {
    return Math.max(0, contentHeight.value - viewportHeight.value);
  }

  function requestScrollTo(top: number) {
    pendingScrollTop = Math.min(maxScroll(), Math.max(0, top));
    scrollRequestId.value += 1;
  }

  function setScrollTop(top: number) {
    scrollTop.value = Math.min(maxScroll(), Math.max(0, top));
  }

  function scrollTopForDayProgress(p: number): number {
    const vh = viewportHeight.value;
    const noonY = yAtAbs((clampDayIndex(p) + 0.5) * MINUTES_PER_DAY);
    return Math.min(maxScroll(), Math.max(0, noonY - vh / 2));
  }

  function applyDayBrowseProgress(p: number) {
    const clamped = clampDayIndex(p);
    dayBrowseProgress.value = clamped;
    const day = dayFromIndex(clamped);
    if (focusedDay.value !== day) focusedDay.value = day;
    requestScrollTo(scrollTopForDayProgress(clamped));
  }

  const cameraScroll = createCameraScroll(
    (top) => requestScrollTo(top),
    () => scrollTop.value,
  );

  function jumpToAbs(abs: number) {
    const top = scrollTopForAbs(abs);
    focusAbs(abs);
    requestScrollTo(top);
  }

  function animateJumpToAbs(abs: number) {
    const top = scrollTopForAbs(abs);
    focusAbs(abs);
    cameraScroll.animateTo(top);
  }

  function scrollTopForAbs(abs: number): number {
    const clamped = Math.min(
      GROUP_SPAN_DAYS * MINUTES_PER_DAY,
      Math.max(0, abs),
    );
    return yAtAbs(clamped) - viewportHeight.value / 2;
  }

  function focusAbs(abs: number) {
    if (dayPickActive.value) abortDayPickInstant();
    const clamped = Math.min(
      GROUP_SPAN_DAYS * MINUTES_PER_DAY,
      Math.max(0, abs),
    );
    const day = Math.min(
      GROUP_SPAN_DAYS,
      Math.max(1, Math.floor(clamped / MINUTES_PER_DAY) + 1),
    );
    focusedDay.value = day;
    dayBrowseProgress.value = day - 1;
    if (browseSpring) browseSpring.jump(day - 1);
  }

  function jumpToDay(day: number, minutesInDay = GROUP_DAY_NOON) {
    const d = Math.min(GROUP_SPAN_DAYS, Math.max(1, Math.round(day)));
    focusedDay.value = d;
    dayBrowseProgress.value = d - 1;
    if (browseSpring) browseSpring.jump(d - 1);
    const mins = Math.min(MINUTES_PER_DAY, Math.max(0, minutesInDay));
    const abs = (d - 1) * MINUTES_PER_DAY + mins;
    requestScrollTo(yAtAbs(abs) - viewportHeight.value / 2);
  }

  function syncDayBrowseFromFocus() {
    stopBrowseAnim();
    const p = focusedDay.value - 1;
    dayBrowseProgress.value = p;
    if (browseSpring) browseSpring.jump(p);
  }

  function recenterFocusedDay() {
    applyDayBrowseProgress(focusedDay.value - 1);
  }

  function stopBrowseAnim() {
    if (stopBrowseLoop) {
      stopBrowseLoop();
      stopBrowseLoop = null;
    }
    browseSpring = null;
  }

  function nudgeDayBrowse(deltaDays: number) {
    stopBrowseAnim();
    applyDayBrowseProgress(dayBrowseProgress.value + deltaDays);
  }

  function settleDayBrowse(onRest?: () => void) {
    const target = Math.round(clampDayIndex(dayBrowseProgress.value));
    if (prefersReducedMotion()) {
      stopBrowseAnim();
      applyDayBrowseProgress(target);
      onRest?.();
      return;
    }
    if (!browseSpring) {
      browseSpring = new SpringValue(dayBrowseProgress.value, SPRING_CARD);
    } else {
      browseSpring.value = dayBrowseProgress.value;
    }
    browseSpring.setTarget(target);
    if (stopBrowseLoop) {
      stopBrowseLoop();
      stopBrowseLoop = null;
    }
    stopBrowseLoop = runSpringFrameLoop([browseSpring], () => {
      if (!browseSpring) return;
      applyDayBrowseProgress(browseSpring.value);
      if (browseSpring.atRest) {
        stopBrowseLoop = null;
        applyDayBrowseProgress(target);
        onRest?.();
      }
    });
  }

  function setZoomUnclamped(percent: number, anchorYInViewport?: number) {
    const next = Math.max(0.5, Math.round(percent * 100) / 100);
    if (Math.abs(next - zoomPercent.value) < 1e-6) return;

    const vh = viewportHeight.value;
    const anchor = anchorYInViewport ?? vh / 2;
    const abs = absAtY(scrollTop.value + anchor);
    zoomPercent.value = next;
    requestScrollTo(yAtAbs(abs) - anchor);
  }

  function abortDayPickInstant() {
    stopZoomAnim();
    stopBrowseAnim();
    zoomSpring = null;
    dayPickActive.value = false;
    exitingDayPick = false;
    exitAfterDay = null;
    exitMinutes = GROUP_DAY_NOON;
    zoomPercent.value = clampZoom(priorZoomPercent.value, SANDBOX_MAX_ZOOM);
    axisChromeVisible.value = true;
  }

  function setZoom(percent: number, anchorYInViewport?: number) {
    if (dayPickActive.value) abortDayPickInstant();
    const next = clampZoom(percent, SANDBOX_MAX_ZOOM);
    if (next === zoomPercent.value) return;
    const vh = viewportHeight.value;
    const anchor = anchorYInViewport ?? vh / 2;
    const abs = absAtY(scrollTop.value + anchor);
    zoomPercent.value = next;
    requestScrollTo(yAtAbs(abs) - anchor);
  }

  function nudgeZoom(deltaSteps: number, anchorYInViewport?: number) {
    setZoom(zoomPercent.value + deltaSteps * ZOOM_STEP, anchorYInViewport);
  }

  function setViewportHeight(h: number) {
    const next = Math.max(1, h);
    const prev = viewportHeight.value;
    if (next === prev) return;
    const prevSpacer = dayPickActive.value
      ? padPx(zoomPercent.value, prev)
      : prev / 2;
    const abs = absAtY(
      scrollTop.value + prev / 2,
      zoomPercent.value,
      prev,
      prevSpacer,
    );
    viewportHeight.value = next;
    requestScrollTo(yAtAbs(abs) - next / 2);
  }

  function syncFocusedDayFromScroll() {
    if (dayPickActive.value) return;
    const vh = viewportHeight.value;
    const abs = absAtY(scrollTop.value + vh / 2);
    if (abs <= 0) {
      focusedDay.value = 1;
      dayBrowseProgress.value = 0;
      return;
    }
    const idx = clampDayIndex(Math.floor(abs / MINUTES_PER_DAY));
    focusedDay.value = idx + 1;
    dayBrowseProgress.value = idx;
  }

  function stopZoomAnim() {
    if (stopZoomLoop) {
      stopZoomLoop();
      stopZoomLoop = null;
    }
  }

  function maybeRevealAxisOnExitZoom() {
    if (!exitingDayPick || axisChromeVisible.value) return;
    const z = zoomSpring?.value ?? zoomPercent.value;
    if (Math.abs(z - priorZoomPercent.value) <= AXIS_REVEAL_ZOOM_EPS) {
      axisChromeVisible.value = true;
    }
  }

  function applySpringZoomFrame() {
    if (!zoomSpring) return;
    const vh = viewportHeight.value;
    setZoomUnclamped(zoomSpring.value, vh / 2);
    if (dayPickActive.value) {
      applyDayBrowseProgress(dayBrowseProgress.value);
    }
    maybeRevealAxisOnExitZoom();
  }

  function animateZoomTo(target: number, onRest?: () => void) {
    const vh = viewportHeight.value;
    if (prefersReducedMotion()) {
      stopZoomAnim();
      if (!zoomSpring) {
        zoomSpring = new SpringValue(zoomPercent.value, SPRING_CAMERA);
      }
      zoomSpring.jump(target);
      setZoomUnclamped(target, vh / 2);
      if (dayPickActive.value && !exitingDayPick) recenterFocusedDay();
      onRest?.();
      return;
    }

    if (!zoomSpring) {
      zoomSpring = new SpringValue(zoomPercent.value, SPRING_CAMERA);
    } else {
      zoomSpring.value = zoomPercent.value;
      zoomSpring.velocity = 0;
    }
    zoomSpring.setTarget(target);
    stopZoomAnim();

    stopZoomLoop = runSpringFrameLoop([zoomSpring], () => {
      applySpringZoomFrame();
      if (zoomSpring && zoomSpring.atRest) {
        stopZoomLoop = null;
        onRest?.();
      }
    });
  }

  function enterDayPick(targetZoomPercent: number) {
    const target = Math.max(0.5, targetZoomPercent);
    if (!dayPickActive.value) {
      priorZoomPercent.value = clampZoom(zoomPercent.value, SANDBOX_MAX_ZOOM);
      dayPickActive.value = true;
      exitingDayPick = false;
      exitAfterDay = null;
      axisChromeVisible.value = false;
      syncDayBrowseFromFocus();
      applyDayBrowseProgress(dayBrowseProgress.value);
    } else if (exitingDayPick) {
      exitingDayPick = false;
      exitAfterDay = null;
      axisChromeVisible.value = false;
    }
    animateZoomTo(target);
  }

  function finishExitDayPick() {
    stopBrowseAnim();
    exitingDayPick = false;
    dayPickActive.value = false;
    const day = exitAfterDay ?? focusedDay.value;
    const minutes = exitMinutes;
    exitAfterDay = null;
    exitMinutes = GROUP_DAY_NOON;
    zoomPercent.value = clampZoom(priorZoomPercent.value, SANDBOX_MAX_ZOOM);
    axisChromeVisible.value = true;
    jumpToDay(day, minutes);
    syncDayBrowseFromFocus();
  }

  function exitDayPick(afterDay?: number, minutes = GROUP_DAY_NOON) {
    exitMinutes = minutes;
    if (!dayPickActive.value) {
      if (afterDay != null) jumpToDay(afterDay, GROUP_DAY_NOON);
      return;
    }
    if (exitingDayPick) {
      if (afterDay != null) exitAfterDay = afterDay;
      return;
    }
    stopBrowseAnim();
    exitingDayPick = true;
    exitAfterDay = afterDay ?? focusedDay.value;
    if (Math.abs(zoomPercent.value - priorZoomPercent.value) <= AXIS_REVEAL_ZOOM_EPS) {
      axisChromeVisible.value = true;
    }
    animateZoomTo(priorZoomPercent.value, () => {
      finishExitDayPick();
    });
  }

  function exitDayPickAtCentreHour() {
    if (!dayPickActive.value) return;
    const snap = snapProgressToHour(dayBrowseProgress.value);
    let dayIndex = snap.dayIndex;
    let minutes = snap.minutes;
    let progress = snap.progress;
    if (dayIndex > MAX_DAY_INDEX) {
      dayIndex = MAX_DAY_INDEX;
      minutes = 23 * 60;
      progress = dayIndex + minutes / MINUTES_PER_DAY - 0.5;
    } else if (dayIndex < MIN_DAY_INDEX) {
      dayIndex = MIN_DAY_INDEX;
      minutes = 0;
      progress = -0.5;
    }
    applyDayBrowseProgress(progress);
    exitDayPick(dayIndex + 1, minutes);
  }

  function takePendingScroll(): number | null {
    const v = pendingScrollTop;
    pendingScrollTop = null;
    return v;
  }

  function resetSession() {
    stopZoomAnim();
    stopBrowseAnim();
    zoomSpring = null;
    browseSpring = null;
    dayPickActive.value = false;
    exitingDayPick = false;
    exitAfterDay = null;
    exitMinutes = GROUP_DAY_NOON;
    zoomPercent.value = SANDBOX_DEFAULT_ZOOM;
    priorZoomPercent.value = SANDBOX_DEFAULT_ZOOM;
    axisChromeVisible.value = true;
    focusedDay.value = 1;
    dayBrowseProgress.value = 0;
    pendingScrollTop = null;
    scrollTop.value = 0;
  }

  return {
    zoomPercent,
    viewportHeight,
    contentHeight,
    spacerPx,
    scrollTop,
    scrollRequestId,
    dayPickActive,
    axisChromeVisible,
    priorZoomPercent,
    dayBrowseProgress,
    focusedDay,
    yAtAbs,
    absAtY,
    setZoom,
    nudgeZoom,
    setZoomUnclamped,
    jumpToDay,
    jumpToAbs,
    animateJumpToAbs,
    syncFocusedDayFromScroll,
    setScrollTop,
    setViewportHeight,
    requestScrollTo,
    takePendingScroll,
    enterDayPick,
    exitDayPick,
    exitDayPickAtCentreHour,
    recenterFocusedDay,
    syncDayBrowseFromFocus,
    nudgeDayBrowse,
    settleDayBrowse,
    resetSession,
  };
}

export function useGroupSandboxCamera(): GroupSandboxCamera {
  if (!singleton) singleton = createCamera();
  return singleton;
}
