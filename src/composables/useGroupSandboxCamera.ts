import { computed, ref, type ComputedRef, type Ref } from "vue";
import { homeWheelTravel } from "../lib/timeline/inertialCoast";
import { navigationSpring, type SpringConfig } from "../lib/timeline/spring";
import { createCameraCore, type CameraControls } from "./useCameraCore";
import {
  GROUP_DAY_NOON,
  GROUP_DAY_RAIL_RADIUS,
  GROUP_SPAN_DAYS,
} from "../lib/timeline/group";
import { dayHeightPx, MINUTES_PER_DAY } from "../lib/timeline/timeMath";

/** Same physical size as before V3.4 T60 (300% when a day was 3 viewports); max matches Home. */
const SANDBOX_DEFAULT_ZOOM = 150;
const SANDBOX_MAX_ZOOM = 200;

export interface GroupSandboxCamera extends CameraControls {
  wheelTravel: typeof homeWheelTravel;
  contentHeight: ComputedRef<number>;
  spacerPx: ComputedRef<number>;
  /** 1–7. */
  focusedDay: Ref<number>;
  yAtAbs: (abs: number, zoom?: number, vh?: number, spacer?: number) => number;
  absAtY: (contentY: number, zoom?: number, vh?: number, spacer?: number) => number;
  jumpToDay: (day: number, minutesInDay?: number) => void;
  /** Leave day-pick if needed, then centre the viewport on `abs` minutes. */
  jumpToAbs: (abs: number) => void;
  /** Same SPRING_CAMERA scroll as Home “Show on timeline”. */
  animateJumpToAbs: (abs: number) => void;
  syncFocusedDayFromScroll: () => void;
  exitDayPick: (afterDay?: number) => void;
  nudgeDayBrowse: (deltaDays: number) => void;
  /** Clear pick/zoom leftover; call on sandbox mount. */
  resetSession: () => void;
}

let singleton: GroupSandboxCamera | null = null;

function clampAbs(abs: number): number {
  return Math.min(GROUP_SPAN_DAYS * MINUTES_PER_DAY, Math.max(0, abs));
}

function createCamera(): GroupSandboxCamera {
  const focusedDay = ref(1);

  /** Space above Day 1: half a viewport, or the rail's reach while day-picking. */
  function spacerFor(zoom: number, vh: number): number {
    if (!controls.dayPickActive.value) return Math.max(1, vh) / 2;
    return GROUP_DAY_RAIL_RADIUS * dayHeightPx(zoom, Math.max(1, vh));
  }

  const spacerPx: ComputedRef<number> = computed(() => spacerFor(controls.zoomPercent.value, controls.viewportHeight.value));

  const contentHeight: ComputedRef<number> = computed(() => {
    const dayH = dayHeightPx(controls.zoomPercent.value, controls.viewportHeight.value);
    const tail = controls.dayPickActive.value ? spacerPx.value : 0;
    return spacerPx.value + GROUP_SPAN_DAYS * dayH + tail;
  });

  function yAtAbs(
    abs: number,
    zoom: number = controls.zoomPercent.value,
    vh: number = controls.viewportHeight.value,
    spacer: number = spacerPx.value,
  ): number {
    const dayH = dayHeightPx(zoom, Math.max(1, vh));
    return spacer + (abs / MINUTES_PER_DAY) * dayH;
  }

  function absAtY(
    contentY: number,
    zoom: number = controls.zoomPercent.value,
    vh: number = controls.viewportHeight.value,
    spacer: number = spacerPx.value,
  ): number {
    const dayH = dayHeightPx(zoom, Math.max(1, vh));
    if (dayH <= 0) return 0;
    return ((contentY - spacer) / dayH) * MINUTES_PER_DAY;
  }

  /** Centre Day `day` (1–7) at `minutesInDay`. */
  function jumpToDay(day: number, minutesInDay = GROUP_DAY_NOON) {
    core.finishZoom(); // its target is measured at the zoom's end (V3.4 T77)
    const d = Math.min(GROUP_SPAN_DAYS, Math.max(1, Math.round(day)));
    focusedDay.value = d;
    core.holdBrowseAt(d - 1);
    const mins = Math.min(MINUTES_PER_DAY, Math.max(0, minutesInDay));
    controls.requestScrollTo(yAtAbs((d - 1) * MINUTES_PER_DAY + mins) - controls.viewportHeight.value / 2);
  }

  const { controls, ...core } = createCameraCore<number, number>({
    defaultZoom: SANDBOX_DEFAULT_ZOOM,
    navigation: {
      zoom: navigationSpring(210),
      scroll: (): SpringConfig => navigationSpring(150, (yAtAbs(60) - yAtAbs(0)) / 60),
    },
    maxZoom: SANDBOX_MAX_ZOOM,
    dayCount: GROUP_SPAN_DAYS,
    contentHeight: () => contentHeight.value,
    pointAt: (y, zoom, vh) => absAtY(y, zoom, vh, spacerFor(zoom, vh)),
    yOf: (abs, zoom, vh) => yAtAbs(abs, zoom, vh, spacerFor(zoom, vh)),
    browseY: (p) => yAtAbs((p + 0.5) * MINUTES_PER_DAY),
    focusIndex: () => focusedDay.value - 1,
    focusDay: (i) => {
      if (focusedDay.value !== i + 1) focusedDay.value = i + 1;
    },
    focusAtCentre: (centreY) => {
      const abs = absAtY(centreY);
      const idx = abs <= 0 ? 0 : Math.min(GROUP_SPAN_DAYS - 1, Math.floor(abs / MINUTES_PER_DAY));
      focusedDay.value = idx + 1;
      controls.dayBrowseProgress.value = idx;
    },
    targetOf: (dayIndex) => dayIndex + 1,
    focusTarget: () => focusedDay.value,
    land: (day, minutes) => jumpToDay(day, minutes),
  });

  /** Leave day-pick if needed and focus the day holding `abs`. */
  function focusAbs(abs: number) {
    if (controls.dayPickActive.value) core.abortDayPick();
    core.finishZoom(); // the caller measures its target next (V3.4 T77)
    const day = Math.min(GROUP_SPAN_DAYS, Math.max(1, Math.floor(clampAbs(abs) / MINUTES_PER_DAY) + 1));
    focusedDay.value = day;
    core.holdBrowseAt(day - 1);
  }

  /** Scroll top that centres `abs`, in the current (non-day-pick) geometry. */
  function scrollTopForAbs(abs: number): number {
    return yAtAbs(clampAbs(abs)) - controls.viewportHeight.value / 2;
  }

  return {
    ...controls,
    wheelTravel: homeWheelTravel,
    contentHeight,
    spacerPx,
    focusedDay,
    yAtAbs,
    absAtY,
    jumpToDay,
    // Leave day-pick first, then measure: day-pick geometry would land near Day 1 (T42, D9).
    jumpToAbs: (abs) => {
      focusAbs(abs);
      controls.requestScrollTo(scrollTopForAbs(abs));
    },
    animateJumpToAbs: (abs) => {
      focusAbs(abs);
      core.animateScrollTo(scrollTopForAbs(abs));
    },
    syncFocusedDayFromScroll: core.syncFocusedFromScroll,
    exitDayPick: (afterDay) => core.exitDayPick(afterDay),
    nudgeDayBrowse: core.nudgeDayBrowse,
    resetSession: () => {
      core.resetCamera();
      focusedDay.value = 1;
    },
  };
}

export function useGroupSandboxCamera(): GroupSandboxCamera {
  if (!singleton) singleton = createCamera();
  return singleton;
}
