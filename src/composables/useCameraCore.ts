// One camera core for Home and the group sandbox (V3.3 T42). Owns everything the two cameras
// used to clone: scroll requests, anchored zoom, the day-pick zoom and its exit, and the day
// browse. A camera differs only by its axis: how a content Y maps to a point (Home: date +
// minutes; Group: absolute minutes below a spacer), its range, its focus and where it lands.
import { computed, ref } from "vue";
import { createRailSlide } from "../lib/motion/railSlide";
import { clampZoom, MINUTES_PER_DAY, snapProgressToHour, ZOOM_STEP, zoomPresets } from "../lib/timeline/timeMath";
import {
  createCameraScroll,
  prefersReducedMotion,
  runSpringFrameLoop,
  SPRING_CAMERA,
  SPRING_CARD,
  type SpringConfig,
  SpringValue,
} from "../lib/timeline/spring";

const NOON = MINUTES_PER_DAY / 2;
/** Exit zoom within this of the restored rate reveals the hour labels (before the spring rests). */
const AXIS_REVEAL_ZOOM_EPS = 0.75;

/**
 * A camera's axis. `P` is a point on it (Home: `{ date, minutes }`; Group: absolute minutes);
 * `T` is a day as a landing target (Home: its ISO date; Group: its day number 1–7).
 */
export interface CameraAxis<P, T> {
  defaultZoom: number;
  maxZoom: number;
  /** Ordinary zoom and scroll only. Day browsing always uses the shared rail motion. */
  navigation?: { zoom: SpringConfig; scroll: () => SpringConfig };
  /** Browse range: day indices 0 … dayCount − 1. */
  dayCount: number;
  contentHeight: () => number;
  /** The point under content Y at this zoom and viewport height. */
  pointAt: (y: number, zoom: number, vh: number) => P;
  /** Content Y of a point at this zoom and viewport height. */
  yOf: (point: P, zoom: number, vh: number) => number;
  /** Content Y of the noon of fractional day index `p` (day browse centres on it). */
  browseY: (p: number) => number;
  /** Day index of the focused day. */
  focusIndex: () => number;
  /** Day browse reached day index `i`. */
  focusDay: (i: number) => void;
  /** The viewport centre moved (scroll, not day-pick). */
  focusAtCentre: (centreY: number) => void;
  /** Day index → landing target. */
  targetOf: (dayIndex: number) => T;
  /** The focused day as a landing target. */
  focusTarget: () => T;
  /** Centre `minutes` of `target` (leaving day-pick). */
  land: (target: T, minutes: number) => void;
}

/** The public controls shared by Home and the group sandbox. */
export type CameraControls = ReturnType<typeof createCameraCore>["controls"];

export function createCameraCore<P, T>(axis: CameraAxis<P, T>) {
  const zoomPercent = ref(axis.defaultZoom);
  const scrollTop = ref(0);
  const viewportHeight = ref(600);
  const scrollRequestId = ref(0);
  const dayPickActive = ref(false);
  /** Axis hour labels — hidden in day-pick; revealed when the exit zoom reaches the prior rate. */
  const axisChromeVisible = ref(true);
  /** Zoom before day-pick; restore target on exit. */
  const priorZoomPercent = ref(axis.defaultZoom);
  /** Day index of the browse centre — fractional while browsing (T09). */
  const dayBrowseProgress = ref(0);
  let pendingScrollTop: number | null = null;

  let zoomSpring: SpringValue | null = null;
  let stopZoomLoop: (() => void) | null = null;
  let browseSpring: SpringValue | null = null;
  let stopBrowseLoop: (() => void) | null = null;
  let exitAfter: T | null = null;
  let exitMinutes = NOON;
  let exitingDayPick = false;
  /** A zoom step's motion (V3.4 T77): where it goes, and the point held still under its anchor. */
  const zoomGoal = ref<number | null>(null);
  let zoomAnchor: { point: P; y: number } | null = null;

  // ── Scroll ─────────────────────────────────────────────────────────────────

  function maxScroll(): number {
    return Math.max(0, axis.contentHeight() - viewportHeight.value);
  }

  function requestScrollTo(top: number) {
    pendingScrollTop = Math.min(maxScroll(), Math.max(0, top));
    scrollRequestId.value += 1;
  }

  function setScrollTop(top: number) {
    scrollTop.value = Math.min(maxScroll(), Math.max(0, top));
  }

  function takePendingScroll(): number | null {
    const v = pendingScrollTop;
    pendingScrollTop = null;
    return v;
  }

  // A zoom interrupted by a jump or wheel has already requested its final anchored position.
  const currentScrollTop = () => pendingScrollTop ?? scrollTop.value;
  const cameraScroll = createCameraScroll(
    (top) => requestScrollTo(top),
    currentScrollTop,
    (top) => Math.min(maxScroll(), Math.max(0, top)),
    axis.navigation?.scroll,
  );

  function setViewportHeight(h: number) {
    const next = Math.max(1, h);
    const prev = viewportHeight.value;
    if (next === prev) return;
    const centre = axis.pointAt(scrollTop.value + prev / 2, zoomPercent.value, prev);
    viewportHeight.value = next;
    requestScrollTo(axis.yOf(centre, zoomPercent.value, next) - next / 2);
  }

  function syncFocusedFromScroll() {
    if (dayPickActive.value) return;
    axis.focusAtCentre(scrollTop.value + viewportHeight.value / 2);
  }

  // ── Zoom ───────────────────────────────────────────────────────────────────

  /** Zoom to `next`, keeping the point under the anchor where it is. */
  function zoomAround(next: number, anchorYInViewport?: number) {
    const vh = viewportHeight.value;
    const anchor = anchorYInViewport ?? vh / 2;
    const point = axis.pointAt(scrollTop.value + anchor, zoomPercent.value, vh);
    zoomPercent.value = next;
    requestScrollTo(axis.yOf(point, next, vh) - anchor);
  }

  /** Apply zoom without the MIN / MAX clamp or step (day-pick camera). */
  function setZoomUnclamped(percent: number, anchorYInViewport?: number) {
    const next = Math.max(0.5, Math.round(percent * 100) / 100);
    if (Math.abs(next - zoomPercent.value) < 1e-6) return;
    zoomAround(next, anchorYInViewport);
  }

  /** The zoom a step is going to (the toolbar's %), else the zoom itself. */
  const zoomTarget = computed(() => zoomGoal.value ?? zoomPercent.value);

  /** Zoom `z`, the held point back under its anchor. */
  function applyAnchoredZoom(z: number) {
    if (!zoomAnchor) return;
    zoomPercent.value = z;
    requestScrollTo(axis.yOf(zoomAnchor.point, z, viewportHeight.value) - zoomAnchor.y);
  }

  /** End a zoom step's motion at its target (a press, a scroll, a jump; V3.4 T77 Q6). */
  function finishZoom() {
    const goal = zoomGoal.value;
    if (goal == null) return;
    stopZoomAnim();
    applyAnchoredZoom(goal);
    zoomGoal.value = null;
    zoomAnchor = null;
  }

  /**
   * Zoom to a step on the camera spring (V3.4 T77 Q3, Q4): the point under the anchor stays put
   * each frame; a step during the motion moves the target and the anchor, not the motion's speed.
   */
  function setZoom(percent: number, anchorYInViewport?: number) {
    if (dayPickActive.value) abortDayPick();
    const next = clampZoom(percent, axis.maxZoom);
    if (next === zoomTarget.value) return;
    cameraScroll.stop();
    const vh = viewportHeight.value;
    const y = anchorYInViewport ?? vh / 2;
    zoomAnchor = { point: axis.pointAt(scrollTop.value + y, zoomPercent.value, vh), y };
    if (prefersReducedMotion()) {
      zoomGoal.value = next;
      finishZoom();
      return;
    }
    const moving = zoomGoal.value != null && zoomSpring != null;
    zoomGoal.value = next;
    if (!moving || !zoomSpring) {
      zoomSpring = new SpringValue(zoomPercent.value, axis.navigation?.zoom ?? SPRING_CAMERA);
    }
    zoomSpring.setTarget(next);
    if (moving) return;
    const spring = zoomSpring;
    stopZoomLoop = runSpringFrameLoop([spring], () => {
      applyAnchoredZoom(spring.value);
      if (spring.atRest) {
        stopZoomLoop = null;
        zoomGoal.value = null;
        zoomAnchor = null;
      }
    });
  }

  function nudgeZoom(deltaSteps: number, anchorYInViewport?: number) {
    setZoom(zoomTarget.value + deltaSteps * ZOOM_STEP, anchorYInViewport);
  }

  /** A wheel notch's scroll (V3.4 T77 Q7): onto the camera spring's target, ending a zoom first. */
  function scrollBy(delta: number) {
    finishZoom();
    cameraScroll.by(delta);
  }

  /** A press, or a touchpad's own scroll: the camera stops moving (a zoom at its target). */
  function finishCameraMotion() {
    finishZoom();
    cameraScroll.stop();
  }

  function stopZoomAnim() {
    if (stopZoomLoop) {
      stopZoomLoop();
      stopZoomLoop = null;
    }
  }

  // ── Day browse ─────────────────────────────────────────────────────────────

  // A wheel step moves the browse centre itself, so the canvas follows the rail through zoom.
  let wheelTarget: number | null = null;
  const wheelSlide = createRailSlide((remaining) => {
    if (wheelTarget == null) return;
    applyDayBrowseProgress(wheelTarget + remaining);
    if (!remaining) wheelTarget = null;
  });

  function stopWheelSlide() {
    if (wheelTarget == null) return;
    wheelTarget = null;
    wheelSlide.stop();
  }

  function stopBrowseAnim() {
    stopWheelSlide();
    if (stopBrowseLoop) {
      stopBrowseLoop();
      stopBrowseLoop = null;
    }
    browseSpring = null;
  }

  function clampDayIndex(p: number): number {
    return Math.min(axis.dayCount - 1, Math.max(0, p));
  }

  function applyDayBrowseProgress(p: number) {
    const clamped = clampDayIndex(p);
    dayBrowseProgress.value = clamped;
    axis.focusDay(Math.round(clamped));
    requestScrollTo(axis.browseY(clamped) - viewportHeight.value / 2);
  }

  /** Hold the browse centre at day index `p` without scrolling (a jump set the focus). */
  function holdBrowseAt(p: number) {
    dayBrowseProgress.value = p;
    if (browseSpring) browseSpring.jump(p);
  }

  /** Seed browse progress from the focus (call when engaging day-pick). */
  function syncDayBrowseFromFocus() {
    stopBrowseAnim();
    holdBrowseAt(axis.focusIndex());
  }

  function recenterFocusedDay() {
    applyDayBrowseProgress(axis.focusIndex());
  }

  /** Wheel steps accumulate. A drag or touchpad takes over at the displayed position. */
  function nudgeDayBrowse(deltaDays: number, motion?: "slide") {
    const from = dayBrowseProgress.value;
    const pending = wheelTarget ?? from;
    stopBrowseAnim();
    if (motion === "slide") {
      wheelTarget = clampDayIndex(pending + deltaDays);
      wheelSlide.start(from - wheelTarget);
    } else {
      applyDayBrowseProgress(from + deltaDays);
    }
  }

  /** Spring settle to the nearest day; optional callback when at rest. */
  function settleDayBrowse(onRest?: () => void) {
    stopWheelSlide();
    const target = Math.round(clampDayIndex(dayBrowseProgress.value));
    if (prefersReducedMotion()) {
      stopBrowseAnim();
      applyDayBrowseProgress(target);
      onRest?.();
      return;
    }
    if (browseSpring) browseSpring.value = dayBrowseProgress.value;
    else browseSpring = new SpringValue(dayBrowseProgress.value, SPRING_CARD);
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

  // ── Day-pick ───────────────────────────────────────────────────────────────

  /** Exit zoom has reached the restored rate — reveal the full hour labels (not wait for rest). */
  function maybeRevealAxisOnExitZoom() {
    if (!exitingDayPick || axisChromeVisible.value) return;
    const z = zoomSpring?.value ?? zoomPercent.value;
    if (Math.abs(z - priorZoomPercent.value) <= AXIS_REVEAL_ZOOM_EPS) axisChromeVisible.value = true;
  }

  function clearExit() {
    exitingDayPick = false;
    exitAfter = null;
    exitMinutes = NOON;
  }

  /** Leave day-pick at once, back at the prior zoom (no landing). */
  function abortDayPick() {
    stopZoomAnim();
    stopBrowseAnim();
    zoomSpring = null;
    zoomGoal.value = null;
    zoomAnchor = null;
    dayPickActive.value = false;
    clearExit();
    zoomPercent.value = clampZoom(priorZoomPercent.value, axis.maxZoom);
    axisChromeVisible.value = true;
  }

  function applySpringZoomFrame() {
    if (!zoomSpring) return;
    setZoomUnclamped(zoomSpring.value, viewportHeight.value / 2);
    if (dayPickActive.value) applyDayBrowseProgress(dayBrowseProgress.value);
    maybeRevealAxisOnExitZoom();
  }

  function animateZoomTo(target: number, onRest?: () => void) {
    stopZoomAnim();
    zoomSpring = new SpringValue(zoomPercent.value, SPRING_CAMERA);
    if (prefersReducedMotion()) {
      zoomSpring.jump(target);
      setZoomUnclamped(target, viewportHeight.value / 2);
      if (dayPickActive.value && !exitingDayPick) recenterFocusedDay();
      onRest?.();
      return;
    }
    zoomSpring.setTarget(target);
    stopZoomLoop = runSpringFrameLoop([zoomSpring], () => {
      applySpringZoomFrame();
      if (zoomSpring?.atRest) {
        stopZoomLoop = null;
        onRest?.();
      }
    });
  }

  function enterDayPick(targetZoomPercent: number) {
    const target = Math.max(0.5, targetZoomPercent);
    if (!dayPickActive.value) {
      cameraScroll.stop();
      priorZoomPercent.value = clampZoom(zoomTarget.value, axis.maxZoom);
      zoomGoal.value = null;
      zoomAnchor = null;
      dayPickActive.value = true;
      exitingDayPick = false;
      exitAfter = null;
      axisChromeVisible.value = false;
      syncDayBrowseFromFocus();
      applyDayBrowseProgress(dayBrowseProgress.value);
    } else if (exitingDayPick) {
      // Re-engage while exiting — cancel the exit restore and keep picking.
      exitingDayPick = false;
      exitAfter = null;
      axisChromeVisible.value = false;
    }
    animateZoomTo(target);
  }

  function finishExitDayPick() {
    stopBrowseAnim();
    exitingDayPick = false;
    dayPickActive.value = false;
    const target = exitAfter ?? axis.focusTarget();
    const minutes = exitMinutes;
    exitAfter = null;
    exitMinutes = NOON;
    zoomPercent.value = clampZoom(priorZoomPercent.value, axis.maxZoom);
    axisChromeVisible.value = true;
    axis.land(target, minutes);
    syncDayBrowseFromFocus();
  }

  function exitDayPick(after?: T, minutes = NOON) {
    exitMinutes = minutes;
    if (!dayPickActive.value) {
      if (after != null) axis.land(after, NOON);
      return;
    }
    if (exitingDayPick) {
      if (after != null) exitAfter = after;
      return;
    }
    stopBrowseAnim();
    exitingDayPick = true;
    exitAfter = after ?? axis.focusTarget();
    // Already at the restored zoom → start the axis load-in now (sooner than the first frame).
    if (Math.abs(zoomPercent.value - priorZoomPercent.value) <= AXIS_REVEAL_ZOOM_EPS) {
      axisChromeVisible.value = true;
    }
    animateZoomTo(priorZoomPercent.value, () => finishExitDayPick());
  }

  /** Zoom back centred on the nearest hour under the current day-pick centre. */
  function exitDayPickAtCentreHour() {
    if (!dayPickActive.value) return;
    const snap = snapProgressToHour(wheelTarget ?? dayBrowseProgress.value);
    const maxDay = axis.dayCount - 1;
    let { dayIndex, minutes, progress } = snap;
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
    exitDayPick(axis.targetOf(dayIndex), minutes);
  }

  /** Clear day-pick, zoom and scroll leftovers (sandbox mount). */
  function resetCamera() {
    stopZoomAnim();
    stopBrowseAnim();
    cameraScroll.stop();
    zoomSpring = null;
    zoomGoal.value = null;
    zoomAnchor = null;
    dayPickActive.value = false;
    clearExit();
    zoomPercent.value = axis.defaultZoom;
    priorZoomPercent.value = axis.defaultZoom;
    axisChromeVisible.value = true;
    dayBrowseProgress.value = 0;
    pendingScrollTop = null;
    scrollTop.value = 0;
  }

  const controls = {
    zoomPercent,
    zoomTarget,
    zoomPresets: zoomPresets(axis.defaultZoom),
    scrollTop,
    viewportHeight,
    scrollRequestId,
    dayPickActive,
    axisChromeVisible,
    priorZoomPercent,
    dayBrowseProgress,
    requestScrollTo,
    setScrollTop,
    takePendingScroll,
    /** Stop scrolling and finish a zoom step at its target. */
    stopScrollAnim: finishCameraMotion,
    scrollBy,
    setViewportHeight,
    setZoom,
    setZoomUnclamped,
    nudgeZoom,
    syncDayBrowseFromFocus,
    recenterFocusedDay,
    settleDayBrowse,
    enterDayPick,
    exitDayPickAtCentreHour,
  };

  // The two screens adapt these helpers to dates or numbered days.
  return {
    controls,
    finishZoom,
    currentScrollTop,
    animateScrollTo: cameraScroll.animateTo,
    syncFocusedFromScroll,
    holdBrowseAt,
    nudgeDayBrowse,
    exitDayPick,
    abortDayPick,
    resetCamera,
  };
}
