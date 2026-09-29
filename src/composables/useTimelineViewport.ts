import { computed, ref, type Ref } from "vue";
import {
  absoluteY,
  addDays,
  clampZoom,
  dateAndMinutesAtY,
  dayHeightPx,
  daysBetween,
  DEFAULT_ZOOM,
  MINUTES_PER_DAY,
  minutesOfDay,
  snapProgressToHour,
  todayLocal,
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

/** Days before / after the strip anchor in the scrollable strip. */
export const DAYS_BEFORE = 400;
export const DAYS_AFTER = 400;
export const TOTAL_DAYS = DAYS_BEFORE + 1 + DAYS_AFTER;

export interface TimelineViewport {
  originDate: Ref<string>;
  focusedDate: Ref<string>;
  zoomPercent: Ref<number>;
  viewportHeight: Ref<number>;
  contentHeight: Ref<number>;
  scrollTop: Ref<number>;
  scrollRequestId: Ref<number>;
  dayPickActive: Ref<boolean>;
  /**
   * Axis hour labels visible. False while day-picking; revealed when exit zoom
   * hits prior (~100%) — or immediately if already there — before spring atRest.
   * Full hour set load-in; day-pick grid stays until finishExit.
   */
  axisChromeVisible: Ref<boolean>;
  /**
   * Zoom % to restore when leaving day-pick. Used by axis load-in roster
   * (end-state geometry) so labels don't flash when zoom finishes settling.
   */
  priorZoomPercent: Ref<number>;
  /** Continuous day index from origin (T09 seamless rail). */
  dayBrowseProgress: Ref<number>;
  setZoom: (percent: number, anchorYInViewport?: number) => void;
  nudgeZoom: (deltaSteps: number, anchorYInViewport?: number) => void;
  setZoomUnclamped: (percent: number, anchorYInViewport?: number) => void;
  shiftFocusedDate: (deltaDays: number) => void;
  jumpToDate: (isoDate: string, minutes?: number) => void;
  /** Spring-damped scroll to date/minutes (Show on timeline). Instant if reduce-motion. */
  animateJumpToDate: (isoDate: string, minutes?: number) => void;
  jumpToNow: () => void;
  /** Library redirect: spring to this start once the canvas has landed on now. */
  armCanvasFollow: (iso: string, minutes: number) => void;
  noteCanvasAtNow: () => void;
  clearCanvasAtNow: () => void;
  syncFocusedDateFromScroll: () => void;
  setScrollTop: (top: number) => void;
  setViewportHeight: (h: number) => void;
  requestScrollTo: (top: number) => void;
  takePendingScroll: () => number | null;
  enterDayPick: (targetZoomPercent: number) => void;
  exitDayPick: (afterIso?: string) => void;
  /** Zoom back centred on the nearest hour under the current day-pick centre. */
  exitDayPickAtCentreHour: () => void;
  recenterFocusedDay: () => void;
  /** Seed browse progress from focusedDate (call when engaging day-pick). */
  syncDayBrowseFromFocus: () => void;
  /** Nudge fractional day progress (wheel/drag); updates focus + canvas. */
  nudgeDayBrowse: (deltaDays: number) => void;
  /** Spring settle to nearest day; optional callback when at rest. */
  settleDayBrowse: (onRest?: () => void) => void;
}

let singleton: TimelineViewport | null = null;

function createViewport(): TimelineViewport {
  const today = todayLocal();
  const originDate = ref(addDays(today, -DAYS_BEFORE));

  const focusedDate = ref(today);
  const zoomPercent = ref(DEFAULT_ZOOM);
  const scrollTop = ref(0);
  const viewportHeight = ref(600);
  const scrollRequestId = ref(0);
  const dayPickActive = ref(false);
  /** Axis time labels — hide in day-pick; reveal when exit zoom hits prior %. */
  const axisChromeVisible = ref(true);
  /** Day index from originDate — fractional while seamless browsing (T09). */
  const dayBrowseProgress = ref(0);
  let pendingScrollTop: number | null = null;

  /** Zoom before day-pick; restore target on exit. */
  const priorZoomPercent = ref(DEFAULT_ZOOM);
  let zoomSpring: SpringValue | null = null;
  let stopZoomLoop: (() => void) | null = null;
  let browseSpring: SpringValue | null = null;
  let stopBrowseLoop: (() => void) | null = null;
  let exitAfterIso: string | null = null;
  let exitMinutes = MINUTES_PER_DAY / 2;
  let exitingDayPick = false;

  const contentHeight = computed(
    () =>
      TOTAL_DAYS * dayHeightPx(zoomPercent.value, viewportHeight.value),
  );

  function requestScrollTo(top: number) {
    const max = Math.max(0, contentHeight.value - viewportHeight.value);
    pendingScrollTop = Math.min(max, Math.max(0, top));
    scrollRequestId.value += 1;
  }

  const cameraScroll = createCameraScroll(
    (top) => requestScrollTo(top),
    () => scrollTop.value,
  );

  function setScrollTop(top: number) {
    const max = Math.max(0, contentHeight.value - viewportHeight.value);
    scrollTop.value = Math.min(max, Math.max(0, top));
  }

  function ensureDateInStrip(iso: string) {
    const minDate = originDate.value;
    const maxDate = addDays(originDate.value, TOTAL_DAYS - 1);
    if (iso >= minDate && iso <= maxDate) return;
    originDate.value = addDays(iso, -DAYS_BEFORE);
  }

  function setViewportHeight(h: number) {
    const next = Math.max(1, h);
    const prev = viewportHeight.value;
    if (next === prev) return;

    const centerY = scrollTop.value + prev / 2;
    const { date, minutes } = dateAndMinutesAtY(
      originDate.value,
      centerY,
      zoomPercent.value,
      prev,
    );

    viewportHeight.value = next;

    const newAbsY = absoluteY(
      originDate.value,
      date,
      minutes,
      zoomPercent.value,
      next,
    );
    requestScrollTo(newAbsY - next / 2);
  }

  function syncFocusedDateFromScroll() {
    if (dayPickActive.value) return;
    const vh = viewportHeight.value;
    const centerY = scrollTop.value + vh / 2;
    const { date } = dateAndMinutesAtY(
      originDate.value,
      centerY,
      zoomPercent.value,
      vh,
    );
    const minDate = originDate.value;
    const maxDate = addDays(originDate.value, TOTAL_DAYS - 1);
    if (date < minDate) {
      focusedDate.value = minDate;
    } else if (date > maxDate) {
      focusedDate.value = maxDate;
    } else {
      focusedDate.value = date;
    }
  }

  /** Apply zoom without MIN/MAX clamp or step (day-pick camera). */
  function setZoomUnclamped(percent: number, anchorYInViewport?: number) {
    const next = Math.max(0.5, Math.round(percent * 100) / 100);
    if (Math.abs(next - zoomPercent.value) < 1e-6) return;

    const vh = viewportHeight.value;
    const anchor = anchorYInViewport ?? vh / 2;
    const absY = scrollTop.value + anchor;
    const { date, minutes } = dateAndMinutesAtY(
      originDate.value,
      absY,
      zoomPercent.value,
      vh,
    );

    zoomPercent.value = next;

    const newAbsY = absoluteY(originDate.value, date, minutes, next, vh);
    requestScrollTo(newAbsY - anchor);
  }

  function setZoom(percent: number, anchorYInViewport?: number) {
    if (dayPickActive.value) {
      abortDayPickInstant();
    }
    const next = clampZoom(percent);
    if (next === zoomPercent.value) return;

    const vh = viewportHeight.value;
    const anchor = anchorYInViewport ?? vh / 2;
    const absY = scrollTop.value + anchor;
    const { date, minutes } = dateAndMinutesAtY(
      originDate.value,
      absY,
      zoomPercent.value,
      vh,
    );

    zoomPercent.value = next;

    const newAbsY = absoluteY(originDate.value, date, minutes, next, vh);
    requestScrollTo(newAbsY - anchor);
  }

  function nudgeZoom(deltaSteps: number, anchorYInViewport?: number) {
    setZoom(zoomPercent.value + deltaSteps * ZOOM_STEP, anchorYInViewport);
  }

  function recenterFocusedDay() {
    applyDayBrowseProgress(
      daysBetween(originDate.value, focusedDate.value),
    );
  }

  function stopBrowseAnim() {
    if (stopBrowseLoop) {
      stopBrowseLoop();
      stopBrowseLoop = null;
    }
    browseSpring = null;
  }

  /** Center viewport on noon of continuous day index `p` (origin-relative). */
  function scrollTopForDayProgress(p: number): number {
    const vh = viewportHeight.value;
    const dayH = dayHeightPx(zoomPercent.value, vh);
    const raw = (p + 0.5) * dayH - vh / 2;
    const max = Math.max(0, contentHeight.value - vh);
    return Math.min(max, Math.max(0, raw));
  }

  function applyDayBrowseProgress(p: number) {
    const minP = 0;
    const maxP = TOTAL_DAYS - 1;
    const clamped = Math.min(maxP, Math.max(minP, p));
    dayBrowseProgress.value = clamped;
    const rounded = Math.round(clamped);
    const iso = addDays(originDate.value, rounded);
    ensureDateInStrip(iso);
    if (focusedDate.value !== iso) focusedDate.value = iso;
    requestScrollTo(scrollTopForDayProgress(clamped));
  }

  function syncDayBrowseFromFocus() {
    stopBrowseAnim();
    const p = daysBetween(originDate.value, focusedDate.value);
    dayBrowseProgress.value = p;
    if (browseSpring) browseSpring.jump(p);
  }

  function nudgeDayBrowse(deltaDays: number) {
    stopBrowseAnim();
    applyDayBrowseProgress(dayBrowseProgress.value + deltaDays);
  }

  function settleDayBrowse(onRest?: () => void) {
    const target = Math.round(dayBrowseProgress.value);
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

  function stopScrollAnim() {
    cameraScroll.stop();
  }

  function scrollTargetFor(isoDate: string, minutes: number): number {
    const vh = viewportHeight.value;
    const y = absoluteY(
      originDate.value,
      isoDate,
      minutes,
      zoomPercent.value,
      vh,
    );
    const raw = minutes <= 0 ? y - vh * 0.08 : y - vh / 2;
    const max = Math.max(0, contentHeight.value - vh);
    return Math.min(max, Math.max(0, raw));
  }

  function jumpToDate(isoDate: string, minutes = 0) {
    stopScrollAnim();
    ensureDateInStrip(isoDate);
    focusedDate.value = isoDate;
    requestScrollTo(scrollTargetFor(isoDate, minutes));
  }

  /** SPRING_CAMERA scroll — speed tracks remaining distance each frame. */
  function animateJumpToDate(isoDate: string, minutes = 0) {
    ensureDateInStrip(isoDate);
    focusedDate.value = isoDate;
    const target = scrollTargetFor(isoDate, minutes);

    cameraScroll.animateTo(target);
  }

  function shiftFocusedDate(deltaDays: number) {
    const next = addDays(focusedDate.value, deltaDays);
    ensureDateInStrip(next);
    focusedDate.value = next;
    if (dayPickActive.value) {
      recenterFocusedDay();
    } else {
      jumpToDate(next, 0);
    }
  }

  function jumpToNow() {
    if (dayPickActive.value) {
      abortDayPickInstant();
    }
    animateJumpToDate(todayLocal(), minutesOfDay());
  }

  /**
   * Armed by Home before the canvas lands on now.
   * Clearing `?ao=` remounts Home (page key is the full URL). The canvas
   * that is going away must not take this; the one that stays snaps to now,
   * then starts the spring.
   */
  let follow: { iso: string; minutes: number } | null = null;
  let atNow = false;
  let followToken = 0;

  function armCanvasFollow(iso: string, minutes: number) {
    follow = { iso, minutes };
  }

  function noteCanvasAtNow() {
    atNow = true;
    const f = follow;
    if (!f) return;
    const token = ++followToken;
    requestAnimationFrame(() => {
      if (token !== followToken || !atNow || follow !== f) return;
      follow = null;
      animateJumpToDate(f.iso, f.minutes);
    });
  }

  function clearCanvasAtNow() {
    atNow = false;
    followToken += 1;
  }

  function stopZoomAnim() {
    if (stopZoomLoop) {
      stopZoomLoop();
      stopZoomLoop = null;
    }
  }

  function revealAxisChrome() {
    axisChromeVisible.value = true;
  }

  function hideAxisChrome() {
    axisChromeVisible.value = false;
  }

  const AXIS_REVEAL_ZOOM_EPS = 0.75;

  /** Exit zoom has reached restored rate — reveal full hour labels (not wait for atRest). */
  function maybeRevealAxisOnExitZoom() {
    if (!exitingDayPick || axisChromeVisible.value) return;
    const z = zoomSpring?.value ?? zoomPercent.value;
    if (Math.abs(z - priorZoomPercent.value) <= AXIS_REVEAL_ZOOM_EPS) {
      revealAxisChrome();
    }
  }

  function abortDayPickInstant() {
    stopZoomAnim();
    stopBrowseAnim();
    zoomSpring = null;
    dayPickActive.value = false;
    exitingDayPick = false;
    exitAfterIso = null;
    exitMinutes = MINUTES_PER_DAY / 2;
    zoomPercent.value = clampZoom(priorZoomPercent.value);
    revealAxisChrome();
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
      priorZoomPercent.value = clampZoom(zoomPercent.value);
      dayPickActive.value = true;
      exitingDayPick = false;
      exitAfterIso = null;
      hideAxisChrome();
      syncDayBrowseFromFocus();
      applyDayBrowseProgress(dayBrowseProgress.value);
    } else if (exitingDayPick) {
      // Re-engage while exiting — cancel exit restore and keep picking
      exitingDayPick = false;
      exitAfterIso = null;
      hideAxisChrome();
    }
    animateZoomTo(target);
  }

  /** Centre `minutes` of `iso`, including midnight (jumpToDate treats 0 as a top pin). */
  function centerOnMinutes(iso: string, minutes: number) {
    stopScrollAnim();
    ensureDateInStrip(iso);
    focusedDate.value = iso;
    const vh = viewportHeight.value;
    const y = absoluteY(
      originDate.value,
      iso,
      minutes,
      zoomPercent.value,
      vh,
    );
    const max = Math.max(0, contentHeight.value - vh);
    requestScrollTo(Math.min(max, Math.max(0, y - vh / 2)));
  }

  function finishExitDayPick() {
    stopBrowseAnim();
    exitingDayPick = false;
    dayPickActive.value = false;
    const iso = exitAfterIso ?? focusedDate.value;
    const minutes = exitMinutes;
    exitAfterIso = null;
    exitMinutes = MINUTES_PER_DAY / 2;
    zoomPercent.value = clampZoom(priorZoomPercent.value);
    revealAxisChrome();
    centerOnMinutes(iso, minutes);
    syncDayBrowseFromFocus();
  }

  function exitDayPick(afterIso?: string, minutes = MINUTES_PER_DAY / 2) {
    exitMinutes = minutes;
    if (!dayPickActive.value) {
      if (afterIso) jumpToDate(afterIso, MINUTES_PER_DAY / 2);
      return;
    }
    if (exitingDayPick) {
      if (afterIso) exitAfterIso = afterIso;
      return;
    }
    stopBrowseAnim();
    exitingDayPick = true;
    exitAfterIso = afterIso ?? focusedDate.value;
    // Already at restored zoom → start axis load-in immediately (sooner than first frame).
    if (Math.abs(zoomPercent.value - priorZoomPercent.value) <= AXIS_REVEAL_ZOOM_EPS) {
      revealAxisChrome();
    }
    animateZoomTo(priorZoomPercent.value, () => {
      finishExitDayPick();
    });
  }

  function exitDayPickAtCentreHour() {
    if (!dayPickActive.value) return;
    const snap = snapProgressToHour(dayBrowseProgress.value);
    const maxDay = TOTAL_DAYS - 1;
    let dayIndex = snap.dayIndex;
    let minutes = snap.minutes;
    let progress = snap.progress;
    if (dayIndex > maxDay) {
      dayIndex = maxDay;
      minutes = 23 * 60;
      progress = dayIndex + minutes / MINUTES_PER_DAY - 0.5;
    } else if (dayIndex < 0) {
      dayIndex = 0;
      minutes = 0;
      progress = -0.5;
    }
    applyDayBrowseProgress(progress);
    exitDayPick(addDays(originDate.value, dayIndex), minutes);
  }

  function takePendingScroll(): number | null {
    const v = pendingScrollTop;
    pendingScrollTop = null;
    return v;
  }

  return {
    originDate,
    focusedDate,
    zoomPercent,
    scrollTop,
    viewportHeight,
    contentHeight,
    scrollRequestId,
    dayPickActive,
    axisChromeVisible,
    priorZoomPercent,
    dayBrowseProgress,
    setZoom,
    nudgeZoom,
    setZoomUnclamped,
    shiftFocusedDate,
    jumpToDate,
    animateJumpToDate,
    jumpToNow,
    armCanvasFollow,
    noteCanvasAtNow,
    clearCanvasAtNow,
    syncFocusedDateFromScroll,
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
  };
}

export function useTimelineViewport(): TimelineViewport {
  if (!singleton) {
    singleton = createViewport();
  }
  return singleton;
}
