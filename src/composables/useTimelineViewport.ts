import { computed, ref, type ComputedRef, type Ref } from "vue";
import { createCameraCore, type CameraControls } from "./useCameraCore";
import { createRailSlide } from "../lib/motion/railSlide";
import { homeWheelTravel } from "../lib/timeline/inertialCoast";
import { RAIL_RADIUS } from "../lib/timeline/railSlots";
import { jumpOvershoot, navigationSpring, type SpringConfig } from "../lib/timeline/spring";
import {
  absoluteY,
  addDays,
  dateAndMinutesAtY,
  dayHeightPx,
  daysBetween,
  DEFAULT_ZOOM,
  hourHeightPx,
  MAX_ZOOM,
  MINUTES_PER_DAY,
  minutesOfDay,
  todayLocal,
} from "../lib/timeline/timeMath";

/** Days before / after the strip anchor in the scrollable strip. */
const DAYS_BEFORE = 400;
const DAYS_AFTER = 400;
export const TOTAL_DAYS = DAYS_BEFORE + 1 + DAYS_AFTER;

type RailMotion = "instant" | "slide";
type CalendarOrigin = { x: number; y: number };

export interface TimelineViewport extends CameraControls {
  originDate: Ref<string>;
  focusedDate: Ref<string>;
  /** Visual distance in days from the focused date to the fixed ring during a scroll or day selection. */
  railSlide: Readonly<Ref<number>>;
  /** Show a jump's destination once while the day rail follows the moving canvas. */
  reviewDate: ComputedRef<string>;
  contentHeight: Ref<number>;
  shiftFocusedDate: (deltaDays: number) => void;
  jumpToDate: (isoDate: string, minutes?: number, rail?: RailMotion) => void;
  /** Spring-damped scroll to date/minutes (Show on timeline). Instant if reduce-motion. */
  animateJumpToDate: (isoDate: string, minutes?: number) => void;
  jumpToNow: () => void;
  /** Follow local midnight only if the canvas is still where Home or Now left it. */
  followAtMidnight: (previousDay: string) => void;
  /** Both calendar entrances reveal the same picker from the centre of the pressed label. */
  calendarOrigin: Readonly<Ref<CalendarOrigin | null>>;
  openCalendar: (event: MouseEvent) => void;
  /** Library redirect: spring to this start once the canvas has landed on now. */
  armCanvasFollow: (iso: string, minutes: number) => void;
  noteCanvasAtNow: () => void;
  clearCanvasAtNow: () => void;
  syncFocusedDateFromScroll: () => void;
  /** Wheel and touchpad travel share the camera spring. */
  wheelTravel: typeof homeWheelTravel;
  exitDayPick: (afterIso?: string) => void;
  nudgeDayBrowse: (deltaDays: number, motion?: "slide") => void;
}

let singleton: TimelineViewport | null = null;

function createViewport(): TimelineViewport {
  const today = todayLocal();
  const originDate = ref(addDays(today, -DAYS_BEFORE));
  const focusedDate = ref(today);
  const railSlide = ref(0);
  const slide = createRailSlide((offset) => { railSlide.value = offset; });
  const landing = ref<{ date: string; forward: boolean } | null>(null);
  const reviewDate = computed(() => landing.value?.date ?? focusedDate.value);
  const calendarOrigin = ref<CalendarOrigin | null>(null);
  let nowLanding: { date: string; minutes: number } | null = null;

  const contentHeight: ComputedRef<number> = computed(
    () => TOTAL_DAYS * dayHeightPx(controls.zoomPercent.value, controls.viewportHeight.value),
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
    return absoluteY(originDate.value, iso, minutes, controls.zoomPercent.value, controls.viewportHeight.value);
  }

  function clampTop(top: number): number {
    const max = Math.max(0, contentHeight.value - controls.viewportHeight.value);
    return Math.min(max, Math.max(0, top));
  }

  /** Midnight pins near the top; any other minute is centred. */
  function scrollTargetFor(isoDate: string, minutes: number): number {
    const vh = controls.viewportHeight.value;
    const y = yOfDate(isoDate, minutes);
    return clampTop(minutes <= 0 ? y - vh * 0.08 : y - vh / 2);
  }

  function focusRailDate(next: string, motion: RailMotion) {
    // Rebase on the visible position, including a reversal or a second click mid-slide.
    const from = railSlide.value - daysBetween(focusedDate.value, next);
    // A distant jump has no shared stops. Never build all the intervening dates.
    if (motion === "slide" && Math.abs(from) <= 2 * RAIL_RADIUS) slide.start(from);
    else slide.stop();
    focusedDate.value = next;
  }

  function jumpToDate(isoDate: string, minutes = 0, rail: RailMotion = "instant") {
    nowLanding = null;
    controls.stopScrollAnim();
    ensureDateInStrip(isoDate);
    focusRailDate(isoDate, rail);
    controls.requestScrollTo(scrollTargetFor(isoDate, minutes));
  }

  /** Speed tracks remaining distance each frame. */
  function animateJumpToDate(isoDate: string, minutes = 0) {
    slide.stop();
    nowLanding = null;
    controls.stopScrollAnim();
    // Measure time before a distant jump moves the strip, and before midnight's top pin.
    const vh = controls.viewportHeight.value;
    const top = core.currentScrollTop();
    const hours = Math.abs(yOfDate(isoDate, minutes) - top - vh / 2) / hourHeightPx(controls.zoomPercent.value, vh);
    ensureDateInStrip(isoDate);
    const target = scrollTargetFor(isoDate, minutes);
    landing.value = { date: isoDate, forward: target > top };
    focusedDate.value = isoDate;
    core.animateScrollTo(target, {
      overshoot: jumpOvershoot(hours),
      onEnd: () => { landing.value = null; },
    });
  }

  /** Centre `minutes` of `iso`, including midnight (jumpToDate treats 0 as a top pin). */
  function centerOnMinutes(iso: string, minutes: number) {
    nowLanding = null;
    controls.stopScrollAnim();
    ensureDateInStrip(iso);
    // A click during day pick can choose a different date from the settled one.
    focusRailDate(iso, "slide");
    controls.requestScrollTo(clampTop(yOfDate(iso, minutes) - controls.viewportHeight.value / 2));
  }

  const { controls, ...core } = createCameraCore<{ date: string; minutes: number }, string>({
    defaultZoom: DEFAULT_ZOOM,
    maxZoom: MAX_ZOOM,
    navigation: {
      zoom: navigationSpring(210),
      scroll: (): SpringConfig => {
        const pixelsPerMinute = dayHeightPx(controls.zoomPercent.value, controls.viewportHeight.value) / MINUTES_PER_DAY;
        return navigationSpring(150, pixelsPerMinute);
      },
    },
    dayCount: TOTAL_DAYS,
    contentHeight: () => contentHeight.value,
    pointAt: (y, zoom, vh) => dateAndMinutesAtY(originDate.value, y, zoom, vh),
    yOf: (p, zoom, vh) => absoluteY(originDate.value, p.date, p.minutes, zoom, vh),
    browseY: (p): number => (p + 0.5) * dayHeightPx(controls.zoomPercent.value, controls.viewportHeight.value),
    focusIndex: () => daysBetween(originDate.value, focusedDate.value),
    focusDay: (i) => {
      slide.stop();
      const iso = addDays(originDate.value, i);
      ensureDateInStrip(iso);
      if (focusedDate.value !== iso) focusedDate.value = iso;
    },
    focusAtCentre: (centreY) => {
      const { date } = dateAndMinutesAtY(originDate.value, centreY, controls.zoomPercent.value, controls.viewportHeight.value);
      // Running a few pixels past midnight shouldn't briefly change the rail's day.
      const end = landing.value;
      if (end && (end.forward ? date > end.date : date < end.date)) {
        focusedDate.value = end.date;
        return;
      }
      const minDate = originDate.value;
      const maxDate = lastDate();
      let next = date;
      if (date < minDate) next = minDate;
      else if (date > maxDate) next = maxDate;
      if (next === focusedDate.value) return;
      focusRailDate(next, end || controls.zoomTarget.value !== controls.zoomPercent.value ? "instant" : "slide");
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
    if (!f) {
      const vh = controls.viewportHeight.value;
      nowLanding = dateAndMinutesAtY(originDate.value, controls.scrollTop.value + vh / 2, controls.zoomPercent.value, vh);
      return;
    }
    const token = ++followToken;
    requestAnimationFrame(() => {
      if (token !== followToken || !atNow || follow !== f) return;
      follow = null;
      animateJumpToDate(f.iso, f.minutes);
    });
  }

  function jumpToNow() {
    if (controls.dayPickActive.value) core.abortDayPick();
    const date = todayLocal();
    const minutes = minutesOfDay();
    animateJumpToDate(date, minutes);
    nowLanding = { date, minutes };
  }

  function followAtMidnight(previousDay: string) {
    const anchor = nowLanding;
    nowLanding = null;
    if (!anchor || anchor.date !== previousDay || focusedDate.value !== previousDay) return;
    if (controls.dayPickActive.value || controls.zoomTarget.value !== controls.zoomPercent.value) return;
    // Scrolling away, even within today, means the user is browsing. Allow for subpixel rounding.
    if (Math.abs(controls.scrollTop.value - scrollTargetFor(anchor.date, anchor.minutes)) <= 1) jumpToNow();
  }

  return {
    originDate,
    focusedDate,
    railSlide,
    reviewDate,
    ...controls,
    contentHeight,
    shiftFocusedDate: (deltaDays) => {
      const next = addDays(focusedDate.value, deltaDays);
      ensureDateInStrip(next);
      focusedDate.value = next;
      if (controls.dayPickActive.value) controls.recenterFocusedDay();
      else jumpToDate(next, 0);
    },
    jumpToDate,
    animateJumpToDate,
    jumpToNow,
    followAtMidnight,
    calendarOrigin,
    openCalendar: (event) => {
      const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
      calendarOrigin.value = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    },
    armCanvasFollow: (iso, minutes) => {
      follow = { iso, minutes };
    },
    noteCanvasAtNow,
    clearCanvasAtNow: () => {
      if (controls.dayPickActive.value) core.abortDayPick();
      slide.stop();
      atNow = false;
      nowLanding = null;
      followToken += 1;
    },
    syncFocusedDateFromScroll: core.syncFocusedFromScroll,
    wheelTravel: homeWheelTravel,
    exitDayPick: (afterIso) => core.exitDayPick(afterIso),
    nudgeDayBrowse: core.nudgeDayBrowse,
  };
}

export function useTimelineViewport(): TimelineViewport {
  if (!singleton) {
    singleton = createViewport();
  }
  return singleton;
}
