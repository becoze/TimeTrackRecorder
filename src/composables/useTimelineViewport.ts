import { computed, ref, type ComputedRef, type Ref } from "vue";
import { createCameraCore } from "./useCameraCore";
import {
  absoluteY,
  addDays,
  dateAndMinutesAtY,
  dayHeightPx,
  daysBetween,
  DEFAULT_ZOOM,
  MAX_ZOOM,
  minutesOfDay,
  todayLocal,
  type ZoomPreset,
} from "../lib/timeline/timeMath";

/** Days before / after the strip anchor in the scrollable strip. */
const DAYS_BEFORE = 400;
const DAYS_AFTER = 400;
export const TOTAL_DAYS = DAYS_BEFORE + 1 + DAYS_AFTER;

export interface TimelineViewport {
  originDate: Ref<string>;
  focusedDate: Ref<string>;
  zoomPercent: Ref<number>;
  /** The zoom a step is going to, else the zoom (the toolbar's %, V3.4 T77 Q5). */
  zoomTarget: Readonly<Ref<number>>;
  /** The toolbar's one-click zooms (V3.4 T77 Q10). */
  zoomPresets: ZoomPreset[];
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
  /** A wheel notch's scroll, on the camera spring (V3.4 T77 Q7). */
  scrollBy: (delta: number) => void;
  /** Stop the camera: a scroll's spring, a zoom step at its target (V3.4 T77 Q6). */
  stopScrollAnim: () => void;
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

  const contentHeight: ComputedRef<number> = computed(
    () => TOTAL_DAYS * dayHeightPx(core.zoomPercent.value, core.viewportHeight.value),
  );

  function lastDate(): string {
    return addDays(originDate.value, TOTAL_DAYS - 1);
  }

  /** Move the strip so `iso` is inside it (anchored 400 days in). */
  function ensureDateInStrip(iso: string) {
    if (iso >= originDate.value && iso <= lastDate()) return;
    originDate.value = addDays(iso, -DAYS_BEFORE);
  }

  function yOfDate(iso: string, minutes: number): number {
    return absoluteY(originDate.value, iso, minutes, core.zoomPercent.value, core.viewportHeight.value);
  }

  function clampTop(top: number): number {
    const max = Math.max(0, contentHeight.value - core.viewportHeight.value);
    return Math.min(max, Math.max(0, top));
  }

  /** Midnight pins near the top; any other minute is centred. */
  function scrollTargetFor(isoDate: string, minutes: number): number {
    const vh = core.viewportHeight.value;
    const y = yOfDate(isoDate, minutes);
    return clampTop(minutes <= 0 ? y - vh * 0.08 : y - vh / 2);
  }

  function jumpToDate(isoDate: string, minutes = 0) {
    core.stopScrollAnim();
    ensureDateInStrip(isoDate);
    focusedDate.value = isoDate;
    core.requestScrollTo(scrollTargetFor(isoDate, minutes));
  }

  /** SPRING_CAMERA scroll — speed tracks remaining distance each frame. */
  function animateJumpToDate(isoDate: string, minutes = 0) {
    core.finishZoom(); // its target is measured at the zoom's end (V3.4 T77)
    ensureDateInStrip(isoDate);
    focusedDate.value = isoDate;
    core.animateScrollTo(scrollTargetFor(isoDate, minutes));
  }

  /** Centre `minutes` of `iso`, including midnight (jumpToDate treats 0 as a top pin). */
  function centerOnMinutes(iso: string, minutes: number) {
    core.stopScrollAnim();
    ensureDateInStrip(iso);
    focusedDate.value = iso;
    core.requestScrollTo(clampTop(yOfDate(iso, minutes) - core.viewportHeight.value / 2));
  }

  const core = createCameraCore<{ date: string; minutes: number }, string>({
    defaultZoom: DEFAULT_ZOOM,
    maxZoom: MAX_ZOOM,
    dayCount: TOTAL_DAYS,
    contentHeight: () => contentHeight.value,
    pointAt: (y, zoom, vh) => dateAndMinutesAtY(originDate.value, y, zoom, vh),
    yOf: (p, zoom, vh) => absoluteY(originDate.value, p.date, p.minutes, zoom, vh),
    browseY: (p): number => (p + 0.5) * dayHeightPx(core.zoomPercent.value, core.viewportHeight.value),
    focusIndex: () => daysBetween(originDate.value, focusedDate.value),
    focusDay: (i) => {
      const iso = addDays(originDate.value, i);
      ensureDateInStrip(iso);
      if (focusedDate.value !== iso) focusedDate.value = iso;
    },
    focusAtCentre: (centreY) => {
      const { date } = dateAndMinutesAtY(originDate.value, centreY, core.zoomPercent.value, core.viewportHeight.value);
      const minDate = originDate.value;
      const maxDate = lastDate();
      if (date < minDate) focusedDate.value = minDate;
      else if (date > maxDate) focusedDate.value = maxDate;
      else focusedDate.value = date;
    },
    targetOf: (dayIndex) => addDays(originDate.value, dayIndex),
    focusTarget: () => focusedDate.value,
    land: (iso, minutes) => centerOnMinutes(iso, minutes),
  });

  /**
   * Armed by Home before the canvas lands on now.
   * Clearing `?ao=` remounts Home (page key is the full URL). The canvas
   * that is going away must not take this; the one that stays snaps to now,
   * then starts the spring.
   */
  let follow: { iso: string; minutes: number } | null = null;
  let atNow = false;
  let followToken = 0;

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

  return {
    originDate,
    focusedDate,
    zoomPercent: core.zoomPercent,
    zoomTarget: core.zoomTarget,
    zoomPresets: core.zoomPresets,
    scrollTop: core.scrollTop,
    viewportHeight: core.viewportHeight,
    contentHeight,
    scrollRequestId: core.scrollRequestId,
    dayPickActive: core.dayPickActive,
    axisChromeVisible: core.axisChromeVisible,
    priorZoomPercent: core.priorZoomPercent,
    dayBrowseProgress: core.dayBrowseProgress,
    setZoom: core.setZoom,
    nudgeZoom: core.nudgeZoom,
    setZoomUnclamped: core.setZoomUnclamped,
    shiftFocusedDate: (deltaDays) => {
      const next = addDays(focusedDate.value, deltaDays);
      ensureDateInStrip(next);
      focusedDate.value = next;
      if (core.dayPickActive.value) core.recenterFocusedDay();
      else jumpToDate(next, 0);
    },
    jumpToDate,
    animateJumpToDate,
    jumpToNow: () => {
      if (core.dayPickActive.value) core.abortDayPick();
      animateJumpToDate(todayLocal(), minutesOfDay());
    },
    armCanvasFollow: (iso, minutes) => {
      follow = { iso, minutes };
    },
    noteCanvasAtNow,
    clearCanvasAtNow: () => {
      atNow = false;
      followToken += 1;
    },
    syncFocusedDateFromScroll: core.syncFocusedFromScroll,
    setScrollTop: core.setScrollTop,
    setViewportHeight: core.setViewportHeight,
    requestScrollTo: core.requestScrollTo,
    scrollBy: core.scrollBy,
    stopScrollAnim: core.stopScrollAnim,
    takePendingScroll: core.takePendingScroll,
    enterDayPick: core.enterDayPick,
    exitDayPick: (afterIso) => core.exitDayPick(afterIso),
    exitDayPickAtCentreHour: core.exitDayPickAtCentreHour,
    recenterFocusedDay: core.recenterFocusedDay,
    syncDayBrowseFromFocus: core.syncDayBrowseFromFocus,
    nudgeDayBrowse: core.nudgeDayBrowse,
    settleDayBrowse: core.settleDayBrowse,
  };
}

export function useTimelineViewport(): TimelineViewport {
  if (!singleton) {
    singleton = createViewport();
  }
  return singleton;
}
