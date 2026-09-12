<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import NowClock from "./NowClock.vue";
import NowMarkBar, { type NowMarkOffset } from "./NowMarkBar.vue";
import { useActivities } from "../../composables/useActivities";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
import {
  findJoinSnapTarget,
  JOIN_SCALE_ACTIVE,
  JUNCTION_EPS,
  JOIN_TOLERANCE_MINUTES,
  junctionOmitFlags,
  layoutJunctions,
  type JunctionNode,
  type SoftJoinContext,
  type SoftJoinMoving,
} from "../../lib/timeline/junctionLayout";
import { maxLabelWidth, type LabelObstacle } from "../../lib/timeline/labelLayout";
import {
  absoluteMinutes,
  aoLocalStartDate,
  encodeChronologicalSpan,
  fromAbsoluteMinutes,
  labelSegmentIndex,
  utcIsoToLocalParts,
  type AoDaySegment,
} from "../../lib/timeline/aoInterval";
import { DOING_END, isDoingEnd, resolveEndAt } from "../../lib/timeline/doing";
import {
  hasDoingCharge,
  paintDoingCharge,
  paintDoingChrome,
  paintDoingPause,
  paintPlayControl,
  pruneDoingCharge,
  type DoingMetrics,
} from "../../lib/timeline/doingPaint";
import {
  assignLanes,
  candidateLanesForSnap,
  laneIndexFromContentX,
  nearestLane,
  spansOverlap,
  spineXFromContentX,
} from "../../lib/timeline/laneLayout";
import {
  prefersReducedMotion,
  SPRING_DIRECT,
  SPRING_JOIN,
  SPRING_LANE,
  SpringValue,
} from "../../lib/timeline/spring";
import {
  railLoadIn,
  railSlotLoadIn,
  railSlotLoadInDurationMs,
} from "../../lib/motion/railLoadIn";
import {
  absoluteY,
  addDays,
  dateAndMinutesAtY,
  dayHeightPx,
  formatHourLabel,
  formatMinutesToTime,
  hourHeightPx,
  hourLabelStep,
  MINUTES_PER_DAY,
  minutesOfDay,
  parseLocalDate,
  showHalfHourTicks,
  SNAP_MINUTES,
  snapMinutes,
  todayLocal,
  yWithinDay,
} from "../../lib/timeline/timeMath";
import { registerCreateAbort } from "../../lib/desktop/homeBack";
import type { ActivityObject } from "../../lib/models/types";
import { TOTAL_DAYS } from "../../composables/useTimelineViewport";

const AXIS_WIDTH = 68;
const BLOCK_INSET = 10;
/** Extra space axis → lane 0 so play chrome stays in the AO pane. */
const LANE0_GUTTER = 18;
/** Compact column width for overlapping AOs (packed left). */
const LANE_COL_W = 56;
/** Gap between packed columns. */
const LANE_GAP = 8;
/** Station ring outer radius (metro hollow-dot style). */
const DOT_RADIUS = 8;
const DIAMOND_R = DOT_RADIUS * 1.3;
/** Corner radius as a fraction of the diamond / play size (soft, still four-sided). */
const ROUND_CORNER_FRAC = 0.28;
/** Horizontal offset of the AO spine (line + endpoint discs) within a lane. */
const SPINE_X = 14;
/** Stroke width for timed (line) AOs — metro rail thickness. */
const LINE_STROKE_W = 10;
/** Hollow ring stroke for single-colour stations. */
const RING_STROKE_W = 3.5;
/** Halftone grid step (px) for junction discs. */
const HALFTONE_STEP = 2.5;
/** Max pointer travel (px) for click → dot instead of line. */
const DOT_DRAG_PX = 6;
const EDGE_SCROLL_PX = 48;
const EDGE_SCROLL_SPEED = 14;

/**
 * Draw ghost in absolute minutes from the viewport origin date,
 * so a drag may cross midnight (T14).
 */
interface DrawPreview {
  startAbs: number;
  endAbs: number;
  /** Ghost spine X follows pointer (content coords). */
  spineX: number;
}

/** Paint/hit/lane segment of one AO on one calendar day (manip-aware). */
interface LiveSegment extends AoDaySegment {
  /** Span continues from the previous day — no start disc. */
  openTop: boolean;
  /** Span continues into the next day — no end disc. */
  openBottom: boolean;
  /** Only the longer segment of an overnight AO carries the topic label. */
  labelled: boolean;
  isDot: boolean;
}

/** An AO together with its segment on the day being painted / hit-tested. */
interface DayEntry {
  ao: ActivityObject;
  seg: LiveSegment;
  /** Live span in absolute minutes (chronological). */
  startAbs: number;
  endAbs: number;
}

/** Post-release Y settle: paint continuous → snapped before/while DB commit. */
interface YSettleState {
  id: number;
  /** Springs carry absolute minutes (may cross midnight). */
  startSpring: SpringValue;
  endSpring: SpringValue;
  commitStartAbs: number;
  commitEndAbs: number;
  originStartAbs: number;
  originEndAbs: number;
}

/** Hit targets for V2.1 line+dot manip (T04). */
type HitZone =
  | "body"
  | "dot"
  | "endpoint-start"
  | "endpoint-end"
  | "expand-start"
  | "expand-end"
  | "play";

interface HitResult {
  id: number;
  zone: HitZone;
}

interface PointerOrigin {
  pointerId: number;
  clientX: number;
  clientY: number;
  contentX: number;
  contentY: number;
  /** Absolute minutes from the viewport origin date at press. */
  absMinutes: number;
  hitId: number | null;
  hitZone: HitZone | null;
  drawing: boolean;
  /** Precision hold in progress (ghost follows until release). */
  precisionHold: boolean;
  /** Direct manipulation in progress. */
  manipulating: boolean;
  /** Click-vs-drag on end / dot: wait for 6px before resize. */
  pendingEndClick: boolean;
}

interface ManipState {
  id: number;
  mode: "move" | "resize-start" | "resize-end" | "dot";
  keepDoing: boolean;
  /** All minutes are absolute from the viewport origin date (cross-midnight safe). */
  originStartAbs: number;
  originEndAbs: number;
  pointerOriginAbs: number;
  previewStartAbs: number;
  previewEndAbs: number;
  /** Column at grab time (for swap when dragging sideways). */
  originLane: number;
  /** Live preferred column while dragging body/dot horizontally. */
  previewLane: number;
  /** Stepless spine X while dragging across columns (content coords). */
  previewSpineX: number | null;
  moved: boolean;
  /** True once pointer moved enough horizontally to change columns. */
  laneMoved: boolean;
}

type PrecisionPhase =
  | "idle"
  | "holding_start"
  | "start_committed"
  | "holding_end";

interface PrecisionState {
  phase: PrecisionPhase;
  /** Absolute minutes — start and end may land on different days. */
  startAbs: number | null;
  ghostAbs: number | null;
  /** Spine X where start was committed (content coords). */
  startSpineX: number | null;
}

const {
  originDate,
  zoomPercent,
  viewportHeight,
  contentHeight,
  scrollTop,
  scrollRequestId,
  dayPickActive,
  axisChromeVisible,
  setScrollTop,
  setViewportHeight,
  syncFocusedDateFromScroll,
  nudgeZoom,
  jumpToNow,
  takePendingScroll,
} = useTimelineViewport();

const { activities, selectedId, refresh, create, select, dismiss, update } =
  useActivities();

const { createMethod, precisionBusy, load: loadCreateMethod } =
  useCreateMethod();

const scrollEl = ref<HTMLElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);

/** Drives now-clock Y at 1 Hz (minutesOfDay includes seconds). */
const nowClockTick = ref(0);
let nowClockTimer: ReturnType<typeof setInterval> | null = null;

const nowViewportY = computed(() => {
  void nowClockTick.value;
  const absY = absoluteY(
    originDate.value,
    todayLocal(),
    minutesOfDay(),
    zoomPercent.value,
    viewportHeight.value,
  );
  return absY - scrollTop.value;
});

const clockVisible = computed(() => {
  const y = nowViewportY.value;
  const vh = viewportHeight.value;
  return y >= -40 && y <= vh + 40;
});

const markBusy = ref(false);

/**
 * Quick mark: create a dot at now + offsetMinutes (clamped to today),
 * open property editor (via create → selectedId), settle into leftmost lane.
 */
async function createMarkAtOffset(offsetMinutes: NowMarkOffset) {
  if (markBusy.value) return;
  markBusy.value = true;
  try {
    const date = todayLocal();
    const raw = minutesOfDay() + offsetMinutes;
    const snapped = snapMinutes(raw);
    const host = scrollEl.value;
    const cssW = host?.clientWidth ?? 800;
    const fromSpineX =
      AXIS_WIDTH + Math.max(SPINE_X, (cssW - AXIS_WIDTH) * 0.4);
    const encoded = encodeChronologicalSpan(
      date,
      date,
      snapped,
      date,
      snapped,
    );
    const created = await create(encoded);
    beginSettleAfterCreate(created.id, date, fromSpineX);
    invalidate();
  } catch (err) {
    console.error("Mark-now create failed", err);
  } finally {
    markBusy.value = false;
  }
}

async function createDoingNow() {
  if (markBusy.value) return;
  markBusy.value = true;
  try {
    const now = new Date();
    const date = todayLocal();
    const host = scrollEl.value;
    const cssW = host?.clientWidth ?? 800;
    const fromSpineX =
      AXIS_WIDTH + Math.max(SPINE_X, (cssW - AXIS_WIDTH) * 0.4);
    const created = await create({
      start_at: now.toISOString(),
      end_at: DOING_END,
    });
    beginSettleAfterCreate(created.id, date, fromSpineX);
    invalidate();
  } catch (err) {
    console.error("Doing create failed", err);
  } finally {
    markBusy.value = false;
  }
}

let rafId = 0;
let needsDraw = true;
/** Axis hour-label load-in (Settings→Home / day-pick exit); mirrors day-rail slots. */
let axisLoadInActive = false;
let axisLoadInStartMs = 0;
let axisLoadInUntilMs = 0;
/** Frozen `date|hour` → stagger index for the whole load-in (no remapping). */
let axisLoadInRoster: Map<string, number> | null = null;
let resizeObserver: ResizeObserver | null = null;
let nowTimer: ReturnType<typeof setInterval> | null = null;
let pointerOrigin: PointerOrigin | null = null;
let preview: DrawPreview | null = null;
let manip: ManipState | null = null;
type EndArm = { kind: "play" | "pause"; id: number };
let endArm: EndArm | null = null;
const playHit = { x: 0, y: 0, r: 12, id: 0, live: false };
let hoverHit: HitResult | null = null;
let precision: PrecisionState = {
  phase: "idle",
  startAbs: null,
  ghostAbs: null,
  startSpineX: null,
};
/** Live pointer content X for draw / precision ghost spine. */
let ghostPointerContentX: number | null = null;
/** Per-AO spine X springs for lane push-away. */
const laneSpineSprings = new Map<number, SpringValue>();
/** Per junction-node key → scale spring (1 = normal, JOIN_SCALE_ACTIVE while joining). */
const joinScaleSprings = new Map<string, SpringValue>();
/** uuid → preferred column (survives reload; not forced by start-time queue). */
const LANE_PREF_STORAGE_KEY = "ttr.v21.lanePrefs";
const lanePrefsByUuid = new Map<string, number>();
/** id → preferred column for live packing (synced from uuid map + manip). */
const lanePrefsById = new Map<number, number>();

function loadLanePrefsFromStorage() {
  try {
    const raw = localStorage.getItem(LANE_PREF_STORAGE_KEY);
    if (!raw) return;
    const obj = JSON.parse(raw) as Record<string, number>;
    lanePrefsByUuid.clear();
    for (const [uuid, lane] of Object.entries(obj)) {
      if (typeof lane === "number" && lane >= 0) {
        lanePrefsByUuid.set(uuid, Math.floor(lane));
      }
    }
  } catch {
    /* ignore */
  }
}

function saveLanePrefsToStorage() {
  try {
    const obj: Record<string, number> = {};
    for (const [uuid, lane] of lanePrefsByUuid) {
      obj[uuid] = lane;
    }
    localStorage.setItem(LANE_PREF_STORAGE_KEY, JSON.stringify(obj));
  } catch {
    /* ignore */
  }
}

function syncLanePrefsFromActivities() {
  lanePrefsById.clear();
  for (const ao of activities.value) {
    const pref = lanePrefsByUuid.get(ao.uuid);
    if (pref != null) lanePrefsById.set(ao.id, pref);
  }
}

function setLanePrefForAo(aoId: number, lane: number) {
  const ao = activities.value.find((a) => a.id === aoId);
  if (!ao) return;
  const L = Math.max(0, Math.floor(lane));
  lanePrefsById.set(aoId, L);
  lanePrefsByUuid.set(ao.uuid, L);
  saveLanePrefsToStorage();
}

/**
 * When dragging an AO into column `newLane`, swap preferences with any
 * overlapping AO that currently sits in / prefers that column.
 */
function swapLanePrefsForOverlap(
  draggedId: number,
  newLane: number,
  previousLane: number,
  entries: DayEntry[],
) {
  const dragged = entries.find((en) => en.ao.id === draggedId);
  if (!dragged) {
    setLanePrefForAo(draggedId, newLane);
    return;
  }
  const dStart = dragged.seg.startMinutes;
  const dEnd = dragged.seg.endMinutes;

  // Snapshot current packing before applying the new preference.
  const snapshot = assignLanes(
    dayLaneSpanInputs(entries).map((input) =>
      input.id === draggedId
        ? { ...input, preferredLane: previousLane }
        : input,
    ),
  );
  const laneOf = new Map(snapshot.map((l) => [l.id, l.lane]));

  for (const en of entries) {
    if (en.ao.id === draggedId) continue;
    if (
      !spansOverlap(dStart, dEnd, en.seg.startMinutes, en.seg.endMinutes)
    ) {
      continue;
    }
    const theirPref = lanePrefsById.get(en.ao.id);
    const theirLane = laneOf.get(en.ao.id);
    if (theirPref === newLane || theirLane === newLane) {
      setLanePrefForAo(en.ao.id, previousLane);
    }
  }
  setLanePrefForAo(draggedId, newLane);
}

let ySettle: YSettleState | null = null;
let motionRaf = 0;
let lastMotionTs = 0;
let edgeScrollRaf = 0;
let lastPointerClientY = 0;
let lastPointerClientX = 0;

/** Left edge of a packed compact lane (content coords). */
function laneOriginX(lane: number): number {
  return AXIS_WIDTH + BLOCK_INSET + LANE0_GUTTER + lane * (LANE_COL_W + LANE_GAP);
}

function laneSpineX(lane: number): number {
  return laneOriginX(lane) + SPINE_X;
}

function clampGhostSpineX(contentX: number, cssW: number): number {
  const minX = AXIS_WIDTH + BLOCK_INSET + LANE0_GUTTER + SPINE_X;
  const maxX = Math.max(minX, cssW - BLOCK_INSET - 8);
  return Math.min(maxX, Math.max(minX, contentX));
}

function ensureLaneSpring(aoId: number, initialX: number): SpringValue {
  let s = laneSpineSprings.get(aoId);
  if (!s) {
    s = new SpringValue(initialX, SPRING_LANE);
    laneSpineSprings.set(aoId, s);
  }
  return s;
}

function stopMotionLoop() {
  if (motionRaf) {
    cancelAnimationFrame(motionRaf);
    motionRaf = 0;
  }
  lastMotionTs = 0;
}

function anyMotionActive(): boolean {
  if (ySettle) return true;
  for (const s of laneSpineSprings.values()) {
    if (!s.atRest) return true;
  }
  for (const s of joinScaleSprings.values()) {
    if (!s.atRest) return true;
  }
  return false;
}

function tickMotion(now: number) {
  const dt = lastMotionTs ? (now - lastMotionTs) / 1000 : 1 / 60;
  lastMotionTs = now;
  let moving = false;

  if (ySettle) {
    const a = ySettle.startSpring.step(dt);
    const b = ySettle.endSpring.step(dt);
    if (a || b) moving = true;
    else {
      const settled = ySettle;
      ySettle = null;
      void persistYSettle(settled);
    }
  }

  for (const s of laneSpineSprings.values()) {
    if (s.step(dt)) moving = true;
  }
  for (const s of joinScaleSprings.values()) {
    if (s.step(dt)) moving = true;
  }

  invalidate();
  if (moving || anyMotionActive()) {
    motionRaf = requestAnimationFrame(tickMotion);
  } else {
    motionRaf = 0;
    lastMotionTs = 0;
  }
}

function ensureMotionLoop() {
  if (motionRaf) return;
  lastMotionTs = 0;
  motionRaf = requestAnimationFrame(tickMotion);
}

/** Persist an absolute span as UTC start_at/end_at (create clamp <24h). */
async function persistSpan(
  id: number,
  startAbs: number,
  endAbs: number,
) {
  const encoded = encodeAbsSpan(startAbs, endAbs);
  const live = activities.value.find((a) => a.id === id);
  await update(id, {
    start_at: encoded.start_at,
    end_at: live && isDoingEnd(live.end_at) ? DOING_END : encoded.end_at,
  });
}

async function persistYSettle(settled: YSettleState) {
  if (
    settled.commitStartAbs === settled.originStartAbs &&
    settled.commitEndAbs === settled.originEndAbs
  ) {
    return;
  }
  try {
    await persistSpan(settled.id, settled.commitStartAbs, settled.commitEndAbs);
  } catch (err) {
    console.error("Direct manip save failed", err);
  }
}

/**
 * Spine X for paint/hit: dragged AO follows pointer steplessly;
 * others spring toward lane target.
 *
 * An overnight AO holds one spring, owned by its start-day segment; the
 * continuation segment takes its own day's exact lane X so two different
 * per-day lanes can never fight over the same spring target.
 */
function spineXForAo(aoId: number, lane: number, animated = true): number {
  if (manip?.id === aoId && manip.previewSpineX != null) {
    return manip.previewSpineX;
  }
  const target = laneSpineX(lane);
  if (!animated) return target;
  const spring = ensureLaneSpring(aoId, target);
  if (prefersReducedMotion() || manip?.id === aoId) {
    spring.jump(target);
    return target;
  }
  spring.setTarget(target);
  if (!spring.atRest) ensureMotionLoop();
  return spring.value;
}

function softJoinContextForManip(): SoftJoinContext | null {
  if (!manip || !manip.moved) return null;
  let moving: SoftJoinMoving = "both";
  if (manip.mode === "resize-start") moving = "start";
  else if (manip.mode === "resize-end") moving = "end";
  else if (manip.mode === "dot") moving = "both";
  else moving = "both";
  return { aoId: manip.id, moving };
}

function joinNodeKey(node: JunctionNode): string {
  // Stable across soft-join minute drift so scale can settle 2→1 after release.
  return `${node.lane}:${[...node.localIds].sort((a, b) => a - b).join("-")}`;
}

const joinScaleWasActive = new Map<string, boolean>();

/** Scale for joining indicator: 2 while soft-joining, springs back to 1 after. */
function joinScaleForNode(node: JunctionNode): number {
  const key = joinNodeKey(node);
  let spring = joinScaleSprings.get(key);
  if (!spring) {
    spring = new SpringValue(1, SPRING_JOIN);
    joinScaleSprings.set(key, spring);
  }
  const target = node.joiningActive ? JOIN_SCALE_ACTIVE : 1;
  const wasActive = joinScaleWasActive.get(key) === true;
  joinScaleWasActive.set(key, node.joiningActive);

  if (prefersReducedMotion()) {
    spring.jump(target);
    return target;
  }

  // Re-enter join: replay enlarge bounce every time (not only the first).
  if (node.joiningActive && !wasActive) {
    spring.jump(1);
    spring.setTarget(JOIN_SCALE_ACTIVE);
    ensureMotionLoop();
    return spring.value;
  }

  spring.setTarget(target);
  if (!spring.atRest) ensureMotionLoop();
  return spring.value;
}

/**
 * After create / far-right place: damped spring from ghost (or drop) spine X
 * to the packed leftmost-free column — even when that column is lane 0.
 */
function beginSettleToLane(
  aoId: number,
  fromSpineX: number,
  toLane: number,
) {
  const toSpineX = laneSpineX(toLane);
  if (Math.abs(toSpineX - fromSpineX) < 2) {
    ensureLaneSpring(aoId, toSpineX).jump(toSpineX);
    return;
  }
  if (prefersReducedMotion()) {
    ensureLaneSpring(aoId, toSpineX).jump(toSpineX);
    return;
  }
  const spring = ensureLaneSpring(aoId, fromSpineX);
  spring.jump(fromSpineX);
  spring.setTarget(toSpineX);
  ensureMotionLoop();
}

function beginSettleAfterCreate(
  createdId: number,
  date: string,
  fromSpineX: number,
) {
  const lanes = assignLanes(dayLaneSpanInputs(dayEntries(date)));
  const layout = lanes.find((l) => l.id === createdId);
  if (!layout) return;
  beginSettleToLane(createdId, fromSpineX, layout.lane);
}

function invalidate() {
  needsDraw = true;
}

/**
 * Snapshot hour labels under **live** zoom + scroll so keys match paint
 * (mount = now camera; day-pick exit ≈ prior/noon). Frozen for the load-in.
 */
function buildAxisLoadInRoster(): Map<string, number> {
  const map = new Map<string, number>();
  const host = scrollEl.value;
  if (!host) return map;

  const vh = Math.max(1, viewportHeight.value || host.clientHeight);
  const zoom = zoomPercent.value;
  const dayH = dayHeightPx(zoom, vh);
  const hourH = hourHeightPx(zoom, vh);
  const step = hourLabelStep(hourH);
  const cssH = host.clientHeight;
  const top = host.scrollTop;

  const firstDay = Math.max(0, Math.floor(top / dayH) - 2);
  const lastDay = Math.min(
    Math.ceil((top + cssH) / dayH) + 2,
    TOTAL_DAYS,
  );

  const entries: { key: string; y: number }[] = [];
  for (let di = firstDay; di < lastDay; di++) {
    const dayTop = di * dayH - top;
    const date = addDays(originDate.value, di);
    for (let hour = 0; hour < 24; hour++) {
      if (hour % step !== 0) continue;
      const y = dayTop + hour * hourH;
      if (y < -64 || y > cssH + 64) continue;
      entries.push({ key: `${date}|${hour}`, y });
    }
  }
  entries.sort((a, b) => a.y - b.y || a.key.localeCompare(b.key));
  entries.forEach((e, i) => map.set(e.key, i));
  return map;
}

/**
 * Discrete top→bottom slot load-in via frozen roster (same as day-rail slots).
 * Keys not in the roster stay hidden until load-in ends (no flash).
 */
function axisLabelLoadInForKey(
  key: string,
): { opacity: number; dy: number } {
  if (!axisLoadInActive || prefersReducedMotion()) {
    return { opacity: 1, dy: 0 };
  }
  const now = performance.now();
  if (now >= axisLoadInUntilMs) {
    axisLoadInActive = false;
    axisLoadInRoster = null;
    return { opacity: 1, dy: 0 };
  }
  const roster = axisLoadInRoster;
  if (!roster) return { opacity: 1, dy: 0 };
  const index = roster.get(key);
  if (index === undefined) {
    return { opacity: 0, dy: -railLoadIn.neighbourTravelPx };
  }
  return railSlotLoadIn(index, now - axisLoadInStartMs);
}

function startAxisLoadIn(retried = false) {
  if (prefersReducedMotion()) return;
  applyPendingScroll();
  const roster = buildAxisLoadInRoster();
  if (roster.size === 0) {
    if (!retried) {
      requestAnimationFrame(() => startAxisLoadIn(true));
      return;
    }
    axisLoadInActive = false;
    axisLoadInRoster = null;
    invalidate();
    return;
  }
  axisLoadInRoster = roster;
  axisLoadInStartMs = performance.now();
  axisLoadInUntilMs =
    axisLoadInStartMs + railSlotLoadInDurationMs(roster.size);
  axisLoadInActive = true;
  invalidate();
}

function syncPrecisionBusy() {
  precisionBusy.value = precision.phase !== "idle";
}

function abortPrecision() {
  precision = {
    phase: "idle",
    startAbs: null,
    ghostAbs: null,
    startSpineX: null,
  };
  ghostPointerContentX = null;
  syncPrecisionBusy();
  stopEdgeScroll();
  scrollEl.value?.classList.remove("is-drawing");
  invalidate();
}

/** T11: cancel unfinished precision / draw (nothing saved yet). */
function abortIncompleteCreate(): boolean {
  let handled = false;
  if (precision.phase !== "idle") {
    abortPrecision();
    handled = true;
  }
  if (
    pointerOrigin &&
    (pointerOrigin.drawing || pointerOrigin.precisionHold)
  ) {
    pointerOrigin = null;
    preview = null;
    stopEdgeScroll();
    scrollEl.value?.classList.remove("is-drawing");
    setHoverCursor(null);
    handled = true;
    invalidate();
  }
  return handled;
}

function readCssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return v || fallback;
}

function colors() {
  return {
    bg: readCssVar("--color-bg", "#f4f5f7"),
    surface: readCssVar("--color-surface", "#ffffff"),
    border: readCssVar("--color-border", "#d8dce3"),
    text: readCssVar("--color-text", "#1a1d24"),
    muted: readCssVar("--color-text-muted", "#5c6573"),
    accent: readCssVar("--color-accent", "#2b6cb0"),
    now: readCssVar("--timeline-now", "#c53030"),
    ghost: readCssVar("--timeline-ghost", "#c5cad3"),
    axisBg: readCssVar("--timeline-axis-bg", "#f0f2f5"),
    todayBand: readCssVar("--timeline-today-band", "#e8f1fb"),
    preview: readCssVar("--timeline-preview", "#2b6cb0"),
  };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** Axis day stamp, en-GB style (e.g. "31 Jul"). */
function formatAxisDayMonth(iso: string): string {
  return parseLocalDate(iso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
}

function truncate(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 0 && ctx.measureText(`${t}…`).width > maxWidth) {
    t = t.slice(0, -1);
  }
  return t.length ? `${t}…` : "";
}

/** Content-space coords from a client pointer event. */
function contentPoint(clientX: number, clientY: number) {
  const el = scrollEl.value;
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  return {
    x: clientX - rect.left,
    y: clientY - rect.top + el.scrollTop,
    viewY: clientY - rect.top,
  };
}

function hitTestTarget(contentX: number, contentY: number): HitResult | null {
  if (contentX < AXIS_WIDTH) return null;
  if (playHit.live && endArm?.kind === "play") {
    const dx = contentX - playHit.x;
    const dy = contentY - playHit.y;
    if (dx * dx + dy * dy <= playHit.r * playHit.r) {
      return { id: playHit.id, zone: "play" };
    }
  }
  const el = scrollEl.value;
  if (!el) return null;

  const zoom = zoomPercent.value;
  const vh = Math.max(1, viewportHeight.value);
  const dayH = dayHeightPx(zoom, vh);
  const dayIndex = Math.floor(contentY / dayH);
  const date = addDays(originDate.value, dayIndex);
  const entries = dayEntries(date);
  if (entries.length === 0) return null;

  const lanes = assignLanes(dayLaneSpanInputs(entries));
  const laneMap = new Map(lanes.map((l) => [l.id, l]));
  const dayTop = dayIndex * dayH;
  const dayStartAbs = dayIndex * MINUTES_PER_DAY;

  // Meet / junction discs: top half → ending AO, bottom half → starting/dot AO.
  const junctionHit = hitTestSharedInstant(
    contentX,
    contentY,
    entries,
    laneMap,
    dayTop,
    dayStartAbs,
    zoom,
    vh,
  );
  if (junctionHit) return junctionHit;

  // Iterate reverse so later/overlapping lanes win topmost paint order
  for (let i = entries.length - 1; i >= 0; i--) {
    const { ao, seg } = entries[i];
    const layout = laneMap.get(ao.id);
    if (!layout) continue;
    const spineX = spineXForAo(ao.id, layout.lane, !seg.openTop);
    // Real endpoints (may sit on the neighbouring day); body uses the segment.
    const full = spanMinutesFromDayStart(entries[i], dayStartAbs);
    const startM = full.start;
    const endM = full.end;
    const y0 = dayTop + yOffsetForMinutes(startM, zoom, vh);
    const isDot = seg.isDot;
    const topic = ao.topic || "untitled";
    const labelX = spineX + DOT_RADIUS + 8;
    // Approx label width for hit (no canvas ctx here); generous overflow.
    const approxLabelW = Math.max(28, Math.min(220, topic.length * 7.2));

    if (isDot) {
      const cx = spineX;
      const dx = contentX - cx;
      const dy = contentY - y0;
      const bodyR = DOT_RADIUS + 6;
      if (dx * dx + dy * dy <= bodyR * bodyR) {
        return { id: ao.id, zone: "dot" };
      }
      if (
        contentX >= labelX &&
        contentX <= labelX + approxLabelW &&
        Math.abs(contentY - y0) <= 12
      ) {
        return { id: ao.id, zone: "dot" };
      }
      const showExpand =
        hoverHit?.id === ao.id ||
        selectedId.value === ao.id ||
        manip?.id === ao.id;
      if (showExpand) {
        const topHy = y0 - DOT_RADIUS - 12;
        const botHy = y0 + DOT_RADIUS + 12;
        if (
          contentX >= cx - 10 &&
          contentX <= cx + 10 &&
          contentY >= topHy - 5 &&
          contentY <= topHy + 5
        ) {
          return { id: ao.id, zone: "expand-start" };
        }
        if (
          contentX >= cx - 10 &&
          contentX <= cx + 10 &&
          contentY >= botHy - 5 &&
          contentY <= botHy + 5
        ) {
          return { id: ao.id, zone: "expand-end" };
        }
      }
    } else {
      const y1 = dayTop + yOffsetForMinutes(endM, zoom, vh);
      // Body extent is clipped to this day; endpoints stay where they really are.
      const topY = dayTop + yOffsetForMinutes(seg.startMinutes, zoom, vh);
      const botY = dayTop + yOffsetForMinutes(seg.endMinutes, zoom, vh);
      const h = Math.max(6, botY - topY);
      const cx = spineX;
      const spineHitW = DOT_RADIUS + 10;
      const labelRight = labelX + approxLabelW;
      const inSpine =
        contentX >= cx - spineHitW &&
        contentX <= cx + spineHitW &&
        contentY >= topY - DOT_RADIUS - 2 &&
        contentY <= botY + DOT_RADIUS + 2;
      const inLabel =
        contentX >= labelX &&
        contentX <= labelRight &&
        contentY >= topY - 2 &&
        contentY <= topY + Math.min(h + 2, 40);

      if (!inSpine && !inLabel) continue;

      const startHitR = DOT_RADIUS + 6;
      const endHitR = isDoingEnd(ao.end_at) ? DIAMOND_R + 6 : DOT_RADIUS + 6;
      const dStart =
        (contentX - cx) * (contentX - cx) + (contentY - y0) * (contentY - y0);
      if (dStart <= startHitR * startHitR) {
        return { id: ao.id, zone: "endpoint-start" };
      }
      const dEnd =
        (contentX - cx) * (contentX - cx) + (contentY - y1) * (contentY - y1);
      if (dEnd <= endHitR * endHitR) {
        return { id: ao.id, zone: "endpoint-end" };
      }
      if (inSpine || inLabel) {
        return { id: ao.id, zone: "body" };
      }
    }
  }
  return null;
}

/**
 * At a shared instant (junction), pick AO by disc half / nearest spine node:
 * top → activity that ends there; bottom → activity that starts / is a dot there.
 */
function hitTestSharedInstant(
  contentX: number,
  contentY: number,
  entries: DayEntry[],
  laneMap: Map<
    string | number,
    { id: string | number; lane: number; laneCount: number }
  >,
  dayTop: number,
  dayStartAbs: number,
  zoom: number,
  vh: number,
): HitResult | null {
  type Touch = {
    id: number;
    minutes: number;
    y: number;
    cx: number;
    role: "start" | "end" | "dot";
  };
  const touches: Touch[] = [];

  for (const en of entries) {
    const ao = en.ao;
    const layout = laneMap.get(ao.id);
    if (!layout) continue;
    const cx = spineXForAo(ao.id, layout.lane, !en.seg.openTop);
    const times = spanMinutesFromDayStart(en, dayStartAbs);
    const isDot = en.seg.isDot;
    const y0 = dayTop + yOffsetForMinutes(times.start, zoom, vh);
    const y1 = dayTop + yOffsetForMinutes(times.end, zoom, vh);

    if (isDot) {
      touches.push({
        id: ao.id,
        minutes: times.start,
        y: y0,
        cx,
        role: "dot",
      });
    } else {
      touches.push({
        id: ao.id,
        minutes: times.start,
        y: y0,
        cx,
        role: "start",
      });
      touches.push({
        id: ao.id,
        minutes: times.end,
        y: y1,
        cx,
        role: "end",
      });
    }
  }

  const near: Touch[] = [];
  for (const t of touches) {
    const ao = entries.find((en) => en.ao.id === t.id)?.ao;
    const r =
      t.role === "end" && ao && isDoingEnd(ao.end_at)
        ? DIAMOND_R + 6
        : DOT_RADIUS + 6;
    const dx = contentX - t.cx;
    const dy = contentY - t.y;
    if (dx * dx + dy * dy <= r * r) near.push(t);
  }
  // Bridge midpoints: if pointer is on the horizontal bridge between spines.
  if (near.length < 2) {
    for (let i = 0; i < touches.length; i++) {
      for (let j = i + 1; j < touches.length; j++) {
        const a = touches[i];
        const b = touches[j];
        if (a.id === b.id) continue;
        if (Math.abs(a.minutes - b.minutes) >= JUNCTION_EPS) continue;
        if (Math.abs(a.cx - b.cx) < 2) continue;
        const y = (a.y + b.y) / 2;
        const x0 = Math.min(a.cx, b.cx);
        const x1 = Math.max(a.cx, b.cx);
        const hitR = DOT_RADIUS + 6;
        if (
          contentY >= y - hitR &&
          contentY <= y + hitR &&
          contentX >= x0 &&
          contentX <= x1
        ) {
          near.push(a, b);
        }
      }
    }
  }
  if (near.length < 2) return null;

  // Prefer the nearest spine node when multiple.
  near.sort((a, b) => {
    const da = (contentX - a.cx) ** 2 + (contentY - a.y) ** 2;
    const db = (contentX - b.cx) ** 2 + (contentY - b.y) ** 2;
    return da - db;
  });

  const minutes = near[0].minutes;
  const group = near.filter((t) => Math.abs(t.minutes - minutes) < JUNCTION_EPS);
  const uniqueIds = new Set(group.map((t) => t.id));
  if (uniqueIds.size < 2) return null;

  const cy = group.reduce((s, t) => s + t.y, 0) / group.length;
  const preferEnd = contentY < cy;
  const ending = group.find((t) => t.role === "end");
  const starting = group.find((t) => t.role === "start" || t.role === "dot");

  if (preferEnd && ending) {
    return { id: ending.id, zone: "endpoint-end" };
  }
  if (!preferEnd && starting) {
    return {
      id: starting.id,
      zone: starting.role === "dot" ? "dot" : "endpoint-start",
    };
  }
  const pick = preferEnd
    ? group.find((t) => t.role === "end") ?? group[0]
    : group.find((t) => t.role === "start" || t.role === "dot") ?? group[0];
  if (pick.role === "end") return { id: pick.id, zone: "endpoint-end" };
  if (pick.role === "dot") return { id: pick.id, zone: "dot" };
  return { id: pick.id, zone: "endpoint-start" };
}

/** Y offset inside a day for minutes that may fall outside [0, 1440] (T14). */
function yOffsetForMinutes(
  minutes: number,
  zoom: number,
  vh: number,
): number {
  return (minutes / MINUTES_PER_DAY) * dayHeightPx(zoom, vh);
}

/** Absolute minutes from the viewport origin date for a content Y. */
function absMinutesAtContentY(contentY: number): number {
  const zoom = zoomPercent.value;
  const vh = Math.max(1, viewportHeight.value);
  const { date, minutes } = dateAndMinutesAtY(
    originDate.value,
    contentY,
    zoom,
    vh,
  );
  return absoluteMinutes(originDate.value, date, minutes);
}

function maxAbsMinutes(): number {
  const dayH = dayHeightPx(zoomPercent.value, Math.max(1, viewportHeight.value));
  return (contentHeight.value / dayH) * MINUTES_PER_DAY;
}

function clampAbs(minutes: number): number {
  return Math.min(maxAbsMinutes(), Math.max(0, minutes));
}

/** Snap absolute minutes to the create grid — no day clamp (overnight allowed). */
function snapAbsMinutes(minutes: number): number {
  return Math.max(0, Math.round(minutes / SNAP_MINUTES) * SNAP_MINUTES);
}

/** A′ storage encoding for an absolute span → UTC instants. */
function encodeAbsSpan(startAbs: number, endAbs: number) {
  const org = originDate.value;
  const a = fromAbsoluteMinutes(org, startAbs);
  const b = fromAbsoluteMinutes(org, endAbs);
  return encodeChronologicalSpan(org, a.date, a.minutes, b.date, b.minutes);
}

/** Wall-clock HH:MM label for absolute minutes. */
function clockLabel(abs: number): string {
  return formatMinutesToTime(fromAbsoluteMinutes(originDate.value, abs).minutes);
}

/** Stored span in absolute minutes (UTC → local vs origin). */
function storedSpanAbs(ao: ActivityObject): {
  startAbs: number;
  endAbs: number;
} {
  const org = originDate.value;
  const start = utcIsoToLocalParts(ao.start_at);
  const end = utcIsoToLocalParts(resolveEndAt(ao.end_at));
  return {
    startAbs: absoluteMinutes(org, start.date, start.minutes),
    endAbs: absoluteMinutes(org, end.date, end.minutes),
  };
}

/** Live span (manip preview / settle spring aware) in absolute minutes. */
function liveSpanAbs(ao: ActivityObject): {
  startAbs: number;
  endAbs: number;
} {
  let startAbs: number;
  let endAbs: number;
  if (manip && manip.id === ao.id) {
    startAbs = manip.previewStartAbs;
    endAbs = manip.previewEndAbs;
  } else if (ySettle && ySettle.id === ao.id) {
    startAbs = ySettle.startSpring.value;
    endAbs = ySettle.endSpring.value;
  } else {
    const stored = storedSpanAbs(ao);
    startAbs = stored.startAbs;
    endAbs = stored.endAbs;
    if (isDoingEnd(ao.end_at)) {
      return { startAbs, endAbs };
    }
  }
  return {
    startAbs: Math.min(startAbs, endAbs),
    endAbs: Math.max(startAbs, endAbs),
  };
}

/** Split an absolute span into per-day segments (A′ ⇒ at most two). */
function segmentsForSpan(startAbs: number, endAbs: number): LiveSegment[] {
  const org = originDate.value;
  if (endAbs - startAbs < JUNCTION_EPS) {
    const at = fromAbsoluteMinutes(org, startAbs);
    return [
      {
        date: at.date,
        startMinutes: at.minutes,
        endMinutes: at.minutes,
        role: "full",
        openTop: false,
        openBottom: false,
        labelled: true,
        isDot: true,
      },
    ];
  }

  const segs: LiveSegment[] = [];
  const firstDay = Math.floor(startAbs / MINUTES_PER_DAY);
  const lastDay = Math.ceil(endAbs / MINUTES_PER_DAY) - 1;
  for (let i = firstDay; i <= lastDay; i++) {
    const dayStart = i * MINUTES_PER_DAY;
    const s = Math.max(startAbs, dayStart) - dayStart;
    const e = Math.min(endAbs, dayStart + MINUTES_PER_DAY) - dayStart;
    if (e - s < JUNCTION_EPS) continue;
    const openTop = startAbs < dayStart - JUNCTION_EPS;
    const openBottom = endAbs > dayStart + MINUTES_PER_DAY + JUNCTION_EPS;
    let role: LiveSegment["role"] = "full";
    if (openTop && openBottom) role = "mid-stub";
    else if (openTop) role = "end-stub";
    else if (openBottom) role = "start-stub";
    segs.push({
      date: addDays(org, i),
      startMinutes: s,
      endMinutes: e,
      role,
      openTop,
      openBottom,
      labelled: false,
      isDot: false,
    });
  }
  const labelIdx = labelSegmentIndex(segs);
  for (let i = 0; i < segs.length; i++) {
    segs[i].labelled = i === labelIdx;
  }
  return segs;
}

/** AOs that touch `viewDate`, with their segment on that day. */
function dayEntries(viewDate: string): DayEntry[] {
  const entries: DayEntry[] = [];
  for (const ao of activities.value) {
    const span = liveSpanAbs(ao);
    const seg = segmentsForSpan(span.startAbs, span.endAbs).find(
      (s) => s.date === viewDate,
    );
    if (!seg) continue;
    entries.push({ ao, seg, startAbs: span.startAbs, endAbs: span.endAbs });
  }
  return entries;
}

/**
 * Full span in minutes relative to one day's midnight — may fall outside
 * [0, 1440]. Used for junctions / endpoint hits so a real endpoint on the
 * neighbouring day never turns into a fake one at midnight.
 */
function spanMinutesFromDayStart(
  entry: DayEntry,
  dayStartAbs: number,
): { start: number; end: number } {
  return {
    start: entry.startAbs - dayStartAbs,
    end: entry.endAbs - dayStartAbs,
  };
}

/** Junction node / bridge belongs to the day it falls in (paint once). */
function junctionInDay(minutes: number): boolean {
  return (
    minutes >= -JUNCTION_EPS && minutes < MINUTES_PER_DAY - JUNCTION_EPS
  );
}

/** Lane inputs for one view day: live segment minutes + preferred columns. */
function dayLaneSpanInputs(entries: DayEntry[]) {
  return entries.map((en) => ({
    id: en.ao.id,
    startMinutes: en.seg.startMinutes,
    endMinutes: en.seg.endMinutes,
    preferredLane:
      manip?.id === en.ao.id ? manip.previewLane : lanePrefsById.get(en.ao.id),
  }));
}

function setHoverCursor(zone: HitZone | null) {
  const el = scrollEl.value;
  if (!el) return;
  if (manip) {
    el.style.cursor =
      manip.mode === "move" || manip.mode === "dot" ? "grabbing" : "ns-resize";
    return;
  }
  if (
    zone === "endpoint-start" ||
    zone === "endpoint-end" ||
    zone === "expand-start" ||
    zone === "expand-end"
  ) {
    el.style.cursor = "ns-resize";
  } else if (zone === "body" || zone === "dot") {
    el.style.cursor = "grab";
  } else {
    el.style.cursor = "crosshair";
  }
}

function doingMetrics(): DoingMetrics {
  return {
    dotR: DOT_RADIUS,
    diamondR: DIAMOND_R,
    roundFrac: ROUND_CORNER_FRAC,
    lineW: LINE_STROKE_W,
    ringW: RING_STROKE_W,
  };
}

function paintStationRing(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  fill: string,
  alphaMul: number,
) {
  ctx.globalAlpha = alphaMul;
  ctx.beginPath();
  ctx.fillStyle = "#ffffff";
  ctx.arc(cx, cy, DOT_RADIUS, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = fill;
  ctx.lineWidth = RING_STROKE_W;
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function paintBlock(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y0: number;
    y1: number;
    isDot: boolean;
    fill: string;
    topic: string;
    startLabel: string;
    endLabel: string;
    selected: boolean;
    ghost?: boolean;
    omitStartDisc?: boolean;
    omitEndDisc?: boolean;
    /** Span continues past this end (cross-midnight) — no disc, no selection ring. */
    openStart?: boolean;
    openEnd?: boolean;
    doing?: boolean;
    pauseArmed?: boolean;
    labelMaxW: number;
    c: ReturnType<typeof colors>;
  },
) {
  const {
    x,
    y0,
    y1,
    isDot,
    fill,
    topic,
    startLabel,
    endLabel,
    selected,
    ghost,
    omitStartDisc,
    omitEndDisc,
    openStart,
    openEnd,
    doing,
    pauseArmed,
    labelMaxW,
    c,
  } = opts;
  const alphaMul = ghost ? 0.55 : 1;
  const cx = x + SPINE_X;

  if (isDot) {
    if (!omitStartDisc) {
      paintStationRing(ctx, cx, y0, fill, alphaMul);
    }

    if (selected) {
      ctx.beginPath();
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2;
      ctx.arc(cx, y0, DOT_RADIUS + 3.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    if (!ghost && labelMaxW > 8) {
      ctx.fillStyle = c.text;
      ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(truncate(ctx, topic, labelMaxW), cx + DOT_RADIUS + 8, y0);
    }
    return;
  }

  const top = Math.min(y0, y1);
  const bot = Math.max(y0, y1);
  const h = Math.max(6, bot - top);
  const paintStart = !omitStartDisc && !openStart;
  const paintEnd = !omitEndDisc && !openEnd;

  if (doing && !ghost) {
    paintDoingChrome({
      ctx,
      colour: fill,
      cx,
      y0,
      y1,
      paintStart,
      paintEnd,
      pauseArmed: !!pauseArmed,
      selected,
      selectedAccent: c.accent,
      alphaMul,
      metrics: doingMetrics(),
    });
  } else {
    ctx.globalAlpha = alphaMul;
    ctx.strokeStyle = fill;
    ctx.lineWidth = LINE_STROKE_W;
    ctx.lineCap = "butt";
    ctx.beginPath();
    ctx.moveTo(cx, top);
    ctx.lineTo(cx, bot);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (paintStart) {
      paintStationRing(ctx, cx, y0, fill, alphaMul);
    }
    if (paintEnd) {
      paintStationRing(ctx, cx, y1, fill, alphaMul);
    }

    if (selected) {
      ctx.strokeStyle = c.accent;
      ctx.lineWidth = 2;
      const rings = [openStart ? null : y0, openEnd ? null : y1];
      for (const yy of rings) {
        if (yy == null) continue;
        ctx.beginPath();
        ctx.arc(cx, yy, DOT_RADIUS + 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  const labelX = cx + DOT_RADIUS + 8;
  if (!ghost && h >= 18 && labelMaxW > 8) {
    ctx.fillStyle = c.text;
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(
      truncate(ctx, topic, labelMaxW),
      labelX,
      top + Math.min(14, h / 2),
    );
  }
  if (!ghost && h >= 34 && labelMaxW > 40) {
    ctx.fillStyle = c.muted;
    ctx.font = '11px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    const range = `${startLabel.slice(0, 5)} – ${endLabel.slice(0, 5)}`;
    ctx.fillText(range, labelX, top + Math.min(28, h / 2 + 14));
  }
}

/** Multi-colour hollow junction ring — same outer size as paintStationRing. */
function paintJunctionNode(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  node: JunctionNode,
  scale = 1,
) {
  const segs = node.segments;
  if (segs.length === 0) return;

  const s = Math.max(0.5, scale);
  // Match paintStationRing: stroke path at DOT_RADIUS, width RING_STROKE_W.
  const rOuter = (DOT_RADIUS + RING_STROKE_W / 2) * s;
  const rInner = Math.max(2, (DOT_RADIUS - RING_STROKE_W / 2) * s);

  ctx.save();
  // Clip to annulus so wedges form a rim (not a tiny filled pie).
  ctx.beginPath();
  ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
  ctx.arc(cx, cy, rInner, 0, Math.PI * 2, true);
  ctx.clip("evenodd");

  if (segs.length === 1) {
    ctx.fillStyle = segs[0].colour;
    ctx.beginPath();
    ctx.arc(cx, cy, rOuter, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Half/half only — never ⅓+ pies (multi-column joins use bridges).
    const top = segs[0]?.colour ?? "#888";
    const bot = segs[1]?.colour ?? top;
    ctx.fillStyle = top;
    ctx.fillRect(cx - rOuter, cy - rOuter, rOuter * 2, rOuter);
    ctx.fillStyle = bot;
    ctx.fillRect(cx - rOuter, cy, rOuter * 2, rOuter);
  }

  // Light halftone near splits.
  const step = HALFTONE_STEP * Math.max(1, s);
  for (let dx = -rOuter; dx <= rOuter; dx += step) {
    for (let dy = -rOuter; dy <= rOuter; dy += step) {
      const distSq = dx * dx + dy * dy;
      if (distSq > rOuter * rOuter || distSq < rInner * rInner) continue;
      const dist = Math.sqrt(distSq) / rOuter;
      const nearSplit =
        segs.length === 2
          ? 1 - Math.min(1, Math.abs(dy) / (rOuter * 0.55))
          : 0.45;
      const alpha = (0.1 + 0.22 * nearSplit) * (1 - dist * 0.35);
      if (alpha < 0.04) continue;
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.beginPath();
      ctx.arc(cx + dx, cy + dy, 0.85 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  // White centre + thin inner hairline (joined-dot indicator look).
  ctx.beginPath();
  ctx.fillStyle = "#ffffff";
  ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
  ctx.fill();
  if (segs.length >= 2) {
    ctx.beginPath();
    ctx.arc(cx, cy, rInner, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.95)";
    ctx.lineWidth = Math.max(1, 1.25 * s);
    ctx.stroke();
  }
}

/** Horizontal ladder bridge with colour transition between column spines. */
function paintJunctionBridge(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  cy: number,
  colour0: string,
  colour1: string,
) {
  const left = Math.min(x0, x1);
  const right = Math.max(x0, x1);
  if (right - left < 4) return;
  const h = DOT_RADIUS * 0.95;
  const yTop = cy - h / 2;
  const cLeft = x0 <= x1 ? colour0 : colour1;
  const cRight = x0 <= x1 ? colour1 : colour0;

  // Soft fill capsule
  ctx.fillStyle = "#ffffff";
  drawRoundedRect(ctx, left, yTop, right - left, h, h / 2);
  ctx.fill();

  // Dual rails with colour transition (image 3).
  const railGap = Math.max(2.5, h * 0.28);
  const yRail0 = cy - railGap / 2;
  const yRail1 = cy + railGap / 2;
  const grad = ctx.createLinearGradient(left, cy, right, cy);
  grad.addColorStop(0, cLeft);
  grad.addColorStop(0.45, cLeft);
  grad.addColorStop(0.55, cRight);
  grad.addColorStop(1, cRight);

  ctx.strokeStyle = grad;
  ctx.lineWidth = 2.25;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(left + DOT_RADIUS * 0.35, yRail0);
  ctx.lineTo(right - DOT_RADIUS * 0.35, yRail0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(left + DOT_RADIUS * 0.35, yRail1);
  ctx.lineTo(right - DOT_RADIUS * 0.35, yRail1);
  ctx.stroke();
}

function paintHandles(
  ctx: CanvasRenderingContext2D,
  opts: {
    x: number;
    y0: number;
    isDot: boolean;
    fill: string;
  },
) {
  const { x, y0, isDot, fill } = opts;
  // Scale / expand handles only on dots (lines use endpoint discs).
  if (!isDot) return;

  const cx = x + SPINE_X;
  const topHy = y0 - DOT_RADIUS - 12;
  const botHy = y0 + DOT_RADIUS + 12;
  ctx.fillStyle = fill;
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1.5;
  for (const yy of [topHy, botHy]) {
    // Compact pill — distinct from endpoint discs (handle-only expand).
    drawRoundedRect(ctx, cx - 6, yy - 2.5, 12, 5, 2);
    ctx.fill();
    ctx.stroke();
  }
}

function paint() {
  const canvas = canvasEl.value;
  const host = scrollEl.value;
  if (!canvas || !host) return;

  const dpr = window.devicePixelRatio || 1;
  const cssW = host.clientWidth;
  const cssH = host.clientHeight;
  const zoom = zoomPercent.value;
  const vh = Math.max(1, viewportHeight.value || cssH);
  const dayH = dayHeightPx(zoom, vh);
  const hourH = hourHeightPx(zoom, vh);
  const dayPick = dayPickActive.value;
  const showAxisText = axisChromeVisible.value;
  /** Grid while day-pick: quarter lines only. Axis text (when revealed) uses full hour set. */
  const axisLabelStep = showAxisText ? hourLabelStep(hourH) : 6;
  const halfTicks = dayPick ? false : showHalfHourTicks(hourH);
  const top = host.scrollTop;
  const c = colors();
  const today = todayLocal();
  const contentW = cssW - AXIS_WIDTH;
  const totalDays = Math.ceil(contentHeight.value / dayH);
  /** Viewport Y for absolute minutes (crosses day boundaries seamlessly). */
  const yView = (abs: number) => (abs / MINUTES_PER_DAY) * dayH - top;
  playHit.live = false;
  const doingFrame = new Map<
    number,
    {
      wrapStart: boolean;
      wrapEnd: boolean;
      pauseArmed: boolean;
    }
  >();

  if (
    canvas.width !== Math.floor(cssW * dpr) ||
    canvas.height !== Math.floor(cssH * dpr)
  ) {
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = c.bg;
  ctx.fillRect(0, 0, cssW, cssH);

  ctx.fillStyle = c.axisBg;
  ctx.fillRect(0, 0, AXIS_WIDTH, cssH);

  const firstDay = Math.max(0, Math.floor(top / dayH) - 1);
  const lastDay = Math.min(Math.ceil((top + cssH) / dayH) + 1, totalDays);

  for (let dayIndex = firstDay; dayIndex < lastDay; dayIndex++) {
    const dayTop = dayIndex * dayH - top;
    const date = addDays(originDate.value, dayIndex);
    const isToday = date === today;

    ctx.fillStyle = isToday ? c.todayBand : c.surface;
    ctx.fillRect(AXIS_WIDTH, dayTop, contentW, dayH);

    ctx.save();
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let hour = 0; hour <= 24; hour++) {
      const y = dayTop + hour * hourH;
      if (y < -24 || y > cssH + 24) continue;

      const isMajor = hour % 6 === 0;
      const showLabel = showAxisText && hour < 24 && hour % axisLabelStep === 0;

      // Axis text independent of day-pick grid thinning (full set while chrome visible).
      if (showLabel) {
        const li = axisLabelLoadInForKey(`${date}|${hour}`);
        if (li.opacity > 0.01) {
          ctx.save();
          ctx.globalAlpha = li.opacity;
          ctx.fillStyle = isMajor ? c.text : c.muted;
          ctx.font = isMajor
            ? '600 12px "Segoe UI", system-ui, sans-serif'
            : '12px "Segoe UI", system-ui, sans-serif';
          ctx.fillText(formatHourLabel(hour), AXIS_WIDTH - 10, y + li.dy);
          ctx.restore();
        }
      }

      // Day stamp lives in the axis beside 00:00 (no header band in content).
      if (showAxisText && hour === 0) {
        ctx.fillStyle = isToday ? c.accent : c.text;
        ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(formatAxisDayMonth(date), AXIS_WIDTH - 10, y + 15);
        ctx.fillStyle = c.muted;
        ctx.font = '10px "Segoe UI", system-ui, sans-serif';
        ctx.fillText(date.slice(0, 4), AXIS_WIDTH - 10, y + 27);
      }

      // Day-pick: skip non-quarter hour *lines* only (labels already drawn).
      if (dayPick && !isMajor && hour !== 24) {
        continue;
      }

      ctx.beginPath();
      if (dayPick) {
        // Midnight solid; 06/12/18 dotted.
        const isDayBoundary = hour === 0 || hour === 24;
        ctx.strokeStyle = isDayBoundary ? c.border : c.ghost;
        ctx.lineWidth = isDayBoundary ? 1.25 : 1;
        ctx.globalAlpha = isDayBoundary ? 0.95 : 0.55;
        if (!isDayBoundary) ctx.setLineDash([3, 5]);
      } else {
        ctx.strokeStyle = isMajor ? c.border : c.ghost;
        ctx.lineWidth = isMajor ? 1.25 : 1;
        ctx.globalAlpha = isMajor ? 0.95 : 0.55;
        if (!isMajor) ctx.setLineDash([3, 5]);
      }
      ctx.moveTo(AXIS_WIDTH, y);
      ctx.lineTo(cssW, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;

      if (halfTicks && hour < 24) {
        const midY = y + hourH / 2;
        if (midY >= -8 && midY <= cssH + 8) {
          ctx.beginPath();
          ctx.strokeStyle = c.ghost;
          ctx.globalAlpha = 0.35;
          ctx.setLineDash([2, 6]);
          ctx.moveTo(AXIS_WIDTH + 8, midY);
          ctx.lineTo(cssW, midY);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }
      }
    }
    ctx.restore();

    // Day boundary at midnight (crosses the axis) — no header band.
    // T12: modestly stronger than prior 1px@0.7 (still quieter than day-pick).
    ctx.strokeStyle = c.border;
    ctx.lineWidth = 1.75;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.moveTo(0, dayTop + dayH);
    ctx.lineTo(cssW, dayTop + dayH);
    ctx.stroke();
    ctx.globalAlpha = 1;

    const entries = dayEntries(date);
    if (entries.length > 0) {
      const dayStartAbs = dayIndex * MINUTES_PER_DAY;
      const lanes = assignLanes(dayLaneSpanInputs(entries));
      const laneMap = new Map(lanes.map((l) => [l.id, l]));
      // Junctions use the *full* span relative to this midnight, so an overnight
      // AO never grows a fake endpoint at 00:00 / 24:00.
      const junctionSpans = entries.map((en) => {
        const layout = laneMap.get(en.ao.id);
        const full = spanMinutesFromDayStart(en, dayStartAbs);
        return {
          id: en.ao.id,
          start: full.start,
          end: full.end,
          colour: en.ao.colour || c.accent,
          lane: layout?.lane ?? 0,
        };
      });
      const softJoin = softJoinContextForManip();
      const junctionLayout = layoutJunctions(
        junctionSpans,
        (lane) => laneSpineX(lane),
        softJoin,
      );
      // A junction is painted by the day it falls in (never twice).
      const junctionNodes = junctionLayout.nodes.filter((n) =>
        junctionInDay(n.minutes),
      );
      const junctionBridges = junctionLayout.bridges.filter((b) =>
        junctionInDay(b.minutes),
      );
      const continuesFromPrevDay = new Map(
        entries.map((en) => [en.ao.id, en.seg.openTop]),
      );
      // Animated spine X via the AO that actually lives on this lane (not a partner).
      for (const node of junctionNodes) {
        node.cx = spineXForAo(
          node.ownerId,
          node.lane,
          !continuesFromPrevDay.get(node.ownerId),
        );
      }
      for (const bridge of junctionBridges) {
        const xA = junctionNodes.find(
          (n) =>
            Math.abs(n.minutes - bridge.minutes) < JUNCTION_EPS &&
            n.lane === bridge.lane0,
        )?.cx;
        const xB = junctionNodes.find(
          (n) =>
            Math.abs(n.minutes - bridge.minutes) < JUNCTION_EPS &&
            n.lane === bridge.lane1,
        )?.cx;
        if (xA != null && xB != null) {
          bridge.x0 = Math.min(xA, xB);
          bridge.x1 = Math.max(xA, xB);
        } else {
          bridge.x0 = laneSpineX(bridge.lane0);
          bridge.x1 = laneSpineX(bridge.lane1);
        }
      }

      const labelObstacles: LabelObstacle[] = entries.map((en) => {
        const layout = laneMap.get(en.ao.id)!;
        const y0 = dayTop + yOffsetForMinutes(en.seg.startMinutes, zoom, vh);
        const y1 = dayTop + yOffsetForMinutes(en.seg.endMinutes, zoom, vh);
        return {
          id: en.ao.id,
          x: spineXForAo(en.ao.id, layout.lane, !en.seg.openTop),
          y0: Math.min(y0, y1) - DOT_RADIUS,
          y1: Math.max(y0, y1) + DOT_RADIUS,
        };
      });

      // Bridges under nodes.
      for (const b of junctionBridges) {
        const by = dayTop + yOffsetForMinutes(b.minutes, zoom, vh);
        paintJunctionBridge(ctx, b.x0, b.x1, by, b.colour0, b.colour1);
      }

      for (const en of entries) {
        const ao = en.ao;
        const seg = en.seg;
        const layout = laneMap.get(ao.id);
        if (!layout) continue;
        const spine = spineXForAo(ao.id, layout.lane, !seg.openTop);
        const x = spine - SPINE_X;
        const full = spanMinutesFromDayStart(en, dayStartAbs);
        const y0 = dayTop + yOffsetForMinutes(seg.startMinutes, zoom, vh);
        const y1 = dayTop + yOffsetForMinutes(seg.endMinutes, zoom, vh);
        const isDot = seg.isDot;
        const showHandles =
          hoverHit?.id === ao.id ||
          selectedId.value === ao.id ||
          manip?.id === ao.id;
        const omit = junctionOmitFlags(
          ao.id,
          full.start,
          full.end,
          junctionNodes,
          spine,
        );
        // While soft-joining, stretch stroke to the join anchor so the line meets the big ring.
        let drawY0 = y0;
        let drawY1 = y1;
        if (omit.omitStart || omit.omitEnd) {
          for (const n of junctionNodes) {
            if (!n.localIds.has(ao.id)) continue;
            if (
              omit.omitStart &&
              Math.abs(n.minutes - full.start) <= JOIN_TOLERANCE_MINUTES + 1
            ) {
              drawY0 = dayTop + yOffsetForMinutes(n.minutes, zoom, vh);
            }
            if (
              omit.omitEnd &&
              Math.abs(n.minutes - full.end) <= JOIN_TOLERANCE_MINUTES + 1
            ) {
              drawY1 = dayTop + yOffsetForMinutes(n.minutes, zoom, vh);
            }
          }
        }
        const labelX = spine + DOT_RADIUS + 8;
        const bandY0 = isDot ? drawY0 - 14 : Math.min(drawY0, drawY1) - 2;
        const bandY1 = isDot ? drawY0 + 14 : Math.min(drawY0, drawY1) + 40;
        // Overnight AO: label once, on its longer day segment.
        const labelMaxW = seg.labelled
          ? maxLabelWidth({
              labelX,
              bandY0,
              bandY1,
              canvasRight: cssW,
              obstacles: labelObstacles,
              selfId: ao.id,
            })
          : 0;

        paintBlock(ctx, {
          x,
          y0: drawY0,
          y1: drawY1,
          isDot,
          fill: ao.colour || c.accent,
          topic: ao.topic,
          startLabel: clockLabel(en.startAbs),
          endLabel: clockLabel(en.endAbs),
          selected: selectedId.value === ao.id,
          omitStartDisc: omit.omitStart,
          omitEndDisc: omit.omitEnd,
          openStart: seg.openTop,
          openEnd: seg.openBottom,
          doing: isDoingEnd(ao.end_at),
          pauseArmed: endArm?.kind === "pause" && endArm.id === ao.id,
          labelMaxW,
          c,
        });

        if (isDoingEnd(ao.end_at)) {
          const prev = doingFrame.get(ao.id) ?? {
            wrapStart: false,
            wrapEnd: false,
            pauseArmed: false,
          };
          if (!omit.omitStart && !seg.openTop) prev.wrapStart = true;
          if (!omit.omitEnd && !seg.openBottom) prev.wrapEnd = true;
          prev.pauseArmed = endArm?.kind === "pause" && endArm.id === ao.id;
          doingFrame.set(ao.id, prev);
        }

        if (
          endArm?.kind === "play" &&
          endArm.id === ao.id &&
          !omit.omitEnd &&
          !seg.openBottom
        ) {
          const hit = paintPlayControl(
            ctx,
            spine,
            isDot ? drawY0 : drawY1,
            ao.colour || c.accent,
            doingMetrics(),
          );
          playHit.x = hit.x;
          playHit.y = hit.y + top;
          playHit.r = hit.r;
          playHit.id = ao.id;
          playHit.live = true;
        }

        if (showHandles) {
          paintHandles(ctx, {
            x,
            y0: drawY0,
            isDot,
            fill: ao.colour || c.accent,
          });
        }
      }

      for (const node of junctionNodes) {
        const ny = dayTop + yOffsetForMinutes(node.minutes, zoom, vh);
        const scale = joinScaleForNode(node);
        paintJunctionNode(ctx, node.cx, ny, node, scale);
      }
    }

    if (isToday) {
      const nowY = dayTop + yWithinDay(minutesOfDay(), zoom, vh);
      if (nowY >= -4 && nowY <= cssH + 4) {
        ctx.strokeStyle = c.now;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(AXIS_WIDTH, nowY);
        ctx.lineTo(cssW, nowY);
        ctx.stroke();

        ctx.fillStyle = c.now;
        ctx.beginPath();
        ctx.moveTo(AXIS_WIDTH - 6, nowY - 5);
        ctx.lineTo(AXIS_WIDTH + 2, nowY);
        ctx.lineTo(AXIS_WIDTH - 6, nowY + 5);
        ctx.closePath();
        ctx.fill();
        // NOW pill retired — mark bar (+NOW / ±offsets) is the right chrome.
      }
    }
  }

  const keepIds = new Set<number>();
  const metrics = doingMetrics();
  const nowMs = performance.now();
  for (const ao of activities.value) {
    keepIds.add(ao.id);
    const sending = isDoingEnd(ao.end_at);
    if (!sending && !hasDoingCharge(ao.id)) continue;
    const span = liveSpanAbs(ao);
    const lane = lanePrefsById.get(ao.id) ?? 0;
    const spine = spineXForAo(ao.id, lane, true);
    const colour = ao.colour || c.accent;
    const frame = doingFrame.get(ao.id);
    paintDoingCharge({
      ctx,
      aoId: ao.id,
      colour,
      cx: spine,
      y0: yView(span.startAbs),
      y1: yView(span.endAbs),
      wrapStart: frame?.wrapStart ?? false,
      wrapEnd: frame?.wrapEnd ?? false,
      nowMs,
      metrics,
      sending,
    });
    if (sending && frame?.wrapEnd && frame.pauseArmed) {
      paintDoingPause(ctx, spine, yView(span.endAbs));
    }
  }
  pruneDoingCharge(keepIds);

  // Live chrome (draw ghost / manip indicator / precision) is painted in
  // absolute minutes so a gesture may cross midnight (T14).
  if (preview) {
    const spineX = clampGhostSpineX(preview.spineX, cssW);
    const x = spineX - SPINE_X;
    const a = Math.min(preview.startAbs, preview.endAbs);
    const b = Math.max(preview.startAbs, preview.endAbs);
    const y0 = yView(a);
    const y1 = yView(b);
    const isDot = b - a < 0.01;
    paintBlock(ctx, {
      x,
      y0,
      y1: isDot ? y0 : y1,
      isDot,
      fill: c.preview,
      topic: "untitled",
      startLabel: clockLabel(a),
      endLabel: clockLabel(b),
      selected: false,
      ghost: true,
      labelMaxW: 120,
      c,
    });

    // Live time label beside preview (snapped indicator for draw end).
    const snapA = snapAbsMinutes(a);
    const snapB = snapAbsMinutes(b);
    const label = isDot
      ? clockLabel(snapA)
      : `${clockLabel(snapA)} – ${clockLabel(snapB)}`;
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    const lw = ctx.measureText(label).width;
    const ly = isDot ? y0 : (y0 + y1) / 2;
    const lx = Math.min(cssW - lw - 16, spineX + DOT_RADIUS + 10);
    drawRoundedRect(ctx, lx, ly - 10, lw + 10, 18, 3);
    ctx.fillStyle = c.preview;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, lx + (lw + 10) / 2, ly);
  }

  // Snapped time indicator while directly manipulating an AO.
  if (manip && manip.moved) {
    const m = manip;
    const snapStart = snapAbsMinutes(m.previewStartAbs);
    const snapEnd = snapAbsMinutes(m.previewEndAbs);
    // Column follows the chronological start day.
    const laneDate = fromAbsoluteMinutes(
      originDate.value,
      Math.min(m.previewStartAbs, m.previewEndAbs),
    ).date;
    const manipLanes = assignLanes(dayLaneSpanInputs(dayEntries(laneDate)));
    const lane = manipLanes.find((l) => l.id === m.id)?.lane ?? 0;
    const sx = spineXForAo(m.id, lane);
    let indAbs: number;
    let indLabel: string;
    if (m.mode === "resize-start") {
      indAbs = m.previewStartAbs;
      indLabel = clockLabel(snapStart);
    } else if (m.mode === "resize-end") {
      indAbs = m.previewEndAbs;
      indLabel = clockLabel(snapEnd);
    } else if (m.mode === "dot") {
      indAbs = m.previewStartAbs;
      indLabel = clockLabel(snapStart);
    } else {
      indAbs = (m.previewStartAbs + m.previewEndAbs) / 2;
      indLabel = `${clockLabel(snapStart)} – ${clockLabel(snapEnd)}`;
    }
    const indY = yView(indAbs);
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    const ilw = ctx.measureText(indLabel).width;
    const ilx = Math.min(cssW - ilw - 16, sx + DOT_RADIUS + 10);
    drawRoundedRect(ctx, ilx, indY - 10, ilw + 10, 18, 3);
    ctx.fillStyle = c.accent;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(indLabel, ilx + (ilw + 10) / 2, indY);
  }

  // Precision placement chrome (ghost / start marker / preview line)
  if (precision.phase !== "idle") {
    const ghostX = clampGhostSpineX(
      ghostPointerContentX ??
        precision.startSpineX ??
        AXIS_WIDTH + BLOCK_INSET + LANE0_GUTTER + SPINE_X,
      cssW,
    );
    const startX = clampGhostSpineX(precision.startSpineX ?? ghostX, cssW);

    if (
      precision.startAbs != null &&
      (precision.phase === "start_committed" ||
        precision.phase === "holding_end")
    ) {
      const sy = yView(precision.startAbs);
      ctx.beginPath();
      ctx.fillStyle = c.preview;
      ctx.arc(startX, sy, DOT_RADIUS + 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = c.preview;
      ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(
        `Start ${clockLabel(precision.startAbs)}`,
        startX + DOT_RADIUS + 10,
        sy,
      );
    }

    if (
      precision.ghostAbs != null &&
      (precision.phase === "holding_start" ||
        precision.phase === "holding_end")
    ) {
      const gy = yView(precision.ghostAbs);

      if (precision.phase === "holding_end" && precision.startAbs != null) {
        const sy = yView(precision.startAbs);
        ctx.beginPath();
        ctx.strokeStyle = c.preview;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 4]);
        ctx.moveTo(startX, sy);
        ctx.lineTo(ghostX, gy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      }

      ctx.beginPath();
      ctx.fillStyle = c.preview;
      ctx.globalAlpha = 0.75;
      ctx.arc(ghostX, gy, DOT_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.stroke();

      const gLabel = clockLabel(precision.ghostAbs);
      ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
      const glw = ctx.measureText(gLabel).width;
      drawRoundedRect(ctx, ghostX + DOT_RADIUS + 8, gy - 10, glw + 10, 18, 3);
      ctx.fillStyle = c.preview;
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(gLabel, ghostX + DOT_RADIUS + 8 + (glw + 10) / 2, gy);
    }
  }

  ctx.strokeStyle = c.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(AXIS_WIDTH + 0.5, 0);
  ctx.lineTo(AXIS_WIDTH + 0.5, cssH);
  ctx.stroke();

  // Precision placement status cue
  if (precision.phase !== "idle") {
    const cue =
      precision.phase === "holding_start"
        ? "Precision · placing start — release to commit · Esc cancel"
        : precision.phase === "start_committed"
          ? "Precision · click-hold to place end · Esc cancel"
          : "Precision · placing end — release to save · Esc cancel";
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(cue).width;
    const bx = AXIS_WIDTH + 12;
    const by = 10;
    drawRoundedRect(ctx, bx, by, tw + 16, 22, 4);
    ctx.fillStyle = c.preview;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(cue, bx + 8, by + 11);
  }
}

function loop() {
  if (
    axisLoadInActive ||
    endArm != null ||
    activities.value.some((a) => isDoingEnd(a.end_at) || hasDoingCharge(a.id))
  ) {
    needsDraw = true;
  }
  if (needsDraw) {
    paint();
    needsDraw = false;
  }
  rafId = requestAnimationFrame(loop);
}

function onScroll() {
  const el = scrollEl.value;
  if (!el) return;
  setScrollTop(el.scrollTop);
  syncFocusedDateFromScroll();
  invalidate();
}

function onWheel(e: WheelEvent) {
  if (!(e.ctrlKey || e.metaKey)) return;
  if (dayPickActive.value) return;
  e.preventDefault();
  const el = scrollEl.value;
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const anchorY = e.clientY - rect.top;
  const direction = e.deltaY > 0 ? -1 : 1;
  nudgeZoom(direction, anchorY);
  invalidate();
}

function applyPendingScroll() {
  const pending = takePendingScroll();
  const el = scrollEl.value;
  if (pending == null || !el) return;
  el.scrollTop = pending;
  setScrollTop(el.scrollTop);
  syncFocusedDateFromScroll();
  invalidate();
}

function stopEdgeScroll() {
  if (edgeScrollRaf) {
    cancelAnimationFrame(edgeScrollRaf);
    edgeScrollRaf = 0;
  }
}

function isGestureScrolling(): boolean {
  return (
    !!pointerOrigin?.drawing ||
    !!pointerOrigin?.precisionHold ||
    !!pointerOrigin?.manipulating ||
    precision.phase === "holding_start" ||
    precision.phase === "holding_end"
  );
}

function tickEdgeScroll() {
  edgeScrollRaf = 0;
  if (!isGestureScrolling() || !scrollEl.value) return;
  const el = scrollEl.value;
  const rect = el.getBoundingClientRect();
  const viewY = lastPointerClientY - rect.top;
  let dy = 0;
  if (viewY < EDGE_SCROLL_PX) {
    dy = -EDGE_SCROLL_SPEED * (1 - viewY / EDGE_SCROLL_PX);
  } else if (viewY > el.clientHeight - EDGE_SCROLL_PX) {
    const t = (viewY - (el.clientHeight - EDGE_SCROLL_PX)) / EDGE_SCROLL_PX;
    dy = EDGE_SCROLL_SPEED * Math.min(1, Math.max(0, t));
  }
  if (dy !== 0) {
    el.scrollTop = Math.max(
      0,
      Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + dy),
    );
    setScrollTop(el.scrollTop);
    syncFocusedDateFromScroll();
    if (pointerOrigin?.drawing) {
      updateDrawPreviewFromClient(lastPointerClientX, lastPointerClientY);
    } else if (pointerOrigin?.precisionHold) {
      updatePrecisionGhostFromClient(lastPointerClientX, lastPointerClientY);
    } else if (pointerOrigin?.manipulating) {
      updateManipFromClient(lastPointerClientX, lastPointerClientY);
    }
    invalidate();
  }
  edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
}

function updateDrawPreviewFromClient(clientX: number, clientY: number) {
  if (!pointerOrigin?.drawing) return;
  const host = scrollEl.value;
  const pt = contentPoint(clientX, clientY);
  if (!pt || !host) return;
  ghostPointerContentX = pt.x;
  preview = {
    startAbs: pointerOrigin.absMinutes,
    endAbs: clampAbs(absMinutesAtContentY(pt.y)),
    spineX: clampGhostSpineX(pt.x, host.clientWidth),
  };
}

function updatePrecisionGhostFromClient(clientX: number, clientY: number) {
  if (!pointerOrigin?.precisionHold) return;
  const pt = contentPoint(clientX, clientY);
  if (!pt) return;
  ghostPointerContentX = pt.x;
  precision.ghostAbs = snapAbsMinutes(clampAbs(absMinutesAtContentY(pt.y)));
}

function updateManipFromClient(clientX: number, clientY: number) {
  if (!manip || !pointerOrigin?.manipulating) return;
  const pt = contentPoint(clientX, clientY);
  if (!pt) return;
  // Stepless: continuous minutes while dragging; snap only on release / indicator.
  const cur = clampAbs(absMinutesAtContentY(pt.y));
  const delta = cur - manip.pointerOriginAbs;

  if (
    Math.abs(clientY - pointerOrigin.clientY) > DOT_DRAG_PX ||
    Math.abs(clientX - pointerOrigin.clientX) > DOT_DRAG_PX
  ) {
    manip.moved = true;
  }

  // Cross-midnight / multi-day allowed; only the loaded timeline range binds moves.
  if (manip.mode === "move") {
    const duration = manip.originEndAbs - manip.originStartAbs;
    let start = manip.originStartAbs + delta;
    let end = start + duration;
    const maxAbs = maxAbsMinutes();
    if (end > maxAbs) {
      end = maxAbs;
      start = end - duration;
    }
    if (start < 0) {
      start = 0;
      end = duration;
    }
    manip.previewStartAbs = start;
    manip.previewEndAbs = end;
  } else if (manip.mode === "resize-start") {
    const end = manip.originEndAbs;
    let start = cur;
    if (start > end) start = end;
    manip.previewStartAbs = start;
    manip.previewEndAbs = end;
  } else if (manip.mode === "resize-end") {
    const start = manip.originStartAbs;
    let end = cur;
    if (end < start) end = start;
    manip.previewStartAbs = start;
    manip.previewEndAbs = end;
  } else if (manip.mode === "dot") {
    manip.previewStartAbs = cur;
    manip.previewEndAbs = cur;
  }

  // Horizontal column placement: stepless follow; snap prefs only on release.
  if (manip.mode === "move" || manip.mode === "dot") {
    const host = scrollEl.value;
    const cssW = host?.clientWidth ?? 800;
    manip.previewSpineX = spineXFromContentX(
      pt.x,
      AXIS_WIDTH,
      BLOCK_INSET,
      SPINE_X,
      cssW,
      LANE0_GUTTER,
    );
    if (Math.abs(clientX - pointerOrigin.clientX) > DOT_DRAG_PX) {
      manip.laneMoved = true;
    }
    const hintLane = laneIndexFromContentX(
      pt.x,
      AXIS_WIDTH,
      BLOCK_INSET,
      LANE_COL_W,
      LANE_GAP,
      LANE0_GUTTER,
    );
    manip.previewLane = hintLane;
  }

  ensureMotionLoop();
}

function beginManip(aoId: number, zone: HitZone, pointerAbs: number) {
  // Cancel any in-flight Y settle for another AO.
  if (ySettle && ySettle.id !== aoId) {
    const abandoned = ySettle;
    ySettle = null;
    void persistYSettle(abandoned);
  }

  const ao = activities.value.find((a) => a.id === aoId);
  if (!ao) return;
  const { startAbs, endAbs } = storedSpanAbs(ao);
  const isDot = Math.abs(endAbs - startAbs) < 0.01;

  let mode: ManipState["mode"] = "move";
  if (zone === "endpoint-start" || zone === "expand-start") {
    mode = "resize-start";
  } else if (zone === "endpoint-end" || zone === "expand-end") {
    mode = "resize-end";
  } else if (zone === "dot") {
    mode = "dot";
  } else if (isDot) {
    mode = "dot";
  } else {
    mode = "move";
  }

  const layout = assignLanes(
    dayLaneSpanInputs(dayEntries(aoLocalStartDate(ao.start_at))),
  ).find((l) => l.id === aoId);
  const originLane = lanePrefsById.get(aoId) ?? layout?.lane ?? 0;

  manip = {
    id: aoId,
    mode,
    keepDoing: isDoingEnd(ao.end_at),
    originStartAbs: startAbs,
    originEndAbs: endAbs,
    pointerOriginAbs: pointerAbs,
    previewStartAbs: startAbs,
    previewEndAbs: endAbs,
    originLane,
    previewLane: originLane,
    previewSpineX: null,
    moved: false,
    laneMoved: false,
  };
}

async function commitManip() {
  if (!manip) return;
  const {
    id,
    previewStartAbs,
    previewEndAbs,
    originStartAbs,
    originEndAbs,
    originLane,
    previewSpineX,
    laneMoved,
    moved,
    mode,
  } = manip;

  if (
    !moved &&
    !laneMoved &&
    previewStartAbs === originStartAbs &&
    previewEndAbs === originEndAbs
  ) {
    manip = null;
    return;
  }

  const org = originDate.value;
  // Lanes live per calendar day; the chronological start day owns the column.
  const laneDate = fromAbsoluteMinutes(
    org,
    Math.min(previewStartAbs, previewEndAbs),
  ).date;

  // Column snap: stepless drag → nearest fitting column (leftmost if no left overlap).
  if (
    laneMoved &&
    previewSpineX != null &&
    (mode === "move" || mode === "dot")
  ) {
    const entries = dayEntries(laneDate);
    const dragged = entries.find((en) => en.ao.id === id);
    const otherEntries = entries.filter((en) => en.ao.id !== id);
    const othersPack = assignLanes(dayLaneSpanInputs(otherEntries));
    const others = otherEntries.map((en) => ({
      id: en.ao.id,
      start: en.seg.startMinutes,
      end: en.seg.endMinutes,
      lane: othersPack.find((l) => l.id === en.ao.id)?.lane ?? 0,
    }));
    const hint = laneIndexFromContentX(
      previewSpineX,
      AXIS_WIDTH,
      BLOCK_INSET,
      LANE_COL_W,
      LANE_GAP,
      LANE0_GUTTER,
    );
    const candidates = candidateLanesForSnap(
      {
        id,
        start: dragged?.seg.startMinutes ?? 0,
        end: dragged?.seg.endMinutes ?? 0,
      },
      others,
    );
    const snapLane = nearestLane(candidates, hint);
    swapLanePrefsForOverlap(id, snapLane, originLane, entries);
    // Damped slide from drop X → leftmost-free / snapped column.
    beginSettleToLane(id, previewSpineX, snapLane);
  }

  // Soft-join snap: pull moving endpoint onto partner within hit-box.
  let rawStartAbs = previewStartAbs;
  let rawEndAbs = previewEndAbs;
  const soft = softJoinContextForManip();
  if (soft) {
    // Join on the day of the moving endpoint; spans stay full (unclipped)
    // relative to that midnight so no fake endpoint appears at 00:00 / 24:00.
    const joinDate = fromAbsoluteMinutes(
      org,
      mode === "resize-end" ? previewEndAbs : previewStartAbs,
    ).date;
    const joinDayStartAbs = absoluteMinutes(org, joinDate, 0);
    const entries = dayEntries(joinDate);
    const lanes = assignLanes(dayLaneSpanInputs(entries));
    const spans = entries.map((en) => {
      const full = spanMinutesFromDayStart(en, joinDayStartAbs);
      return {
        id: en.ao.id,
        start: full.start,
        end: full.end,
        colour: en.ao.colour || "#888",
        lane: lanes.find((l) => l.id === en.ao.id)?.lane ?? 0,
      };
    });
    const snap = findJoinSnapTarget(spans, soft);
    if (snap) {
      const snapAbs = joinDayStartAbs + snap.snapTo;
      if (snap.applyTo === "start") {
        rawStartAbs = snapAbs;
        if (mode === "dot") rawEndAbs = snapAbs;
        else if (rawStartAbs > rawEndAbs) rawEndAbs = rawStartAbs;
      } else {
        rawEndAbs = snapAbs;
        if (mode === "dot") rawStartAbs = snapAbs;
        else if (rawEndAbs < rawStartAbs) rawStartAbs = rawEndAbs;
      }
    }
  }

  manip = null;

  // No start/end swap: encodeChronologicalSpan keeps A′ overnight encoding.
  const startAbs = Math.min(
    snapAbsMinutes(rawStartAbs),
    snapAbsMinutes(rawEndAbs),
  );
  const endAbs = Math.max(
    snapAbsMinutes(rawStartAbs),
    snapAbsMinutes(rawEndAbs),
  );

  // Keep join scale springs settling 2→1 after release (joiningActive clears).
  ensureMotionLoop();

  const alreadySnapped =
    Math.abs(previewStartAbs - startAbs) < 0.05 &&
    Math.abs(previewEndAbs - endAbs) < 0.05;

  if (prefersReducedMotion() || alreadySnapped) {
    if (startAbs === originStartAbs && endAbs === originEndAbs) return;
    try {
      await persistSpan(id, startAbs, endAbs);
    } catch (err) {
      console.error("Direct manip save failed", err);
    }
    return;
  }

  ySettle = {
    id,
    startSpring: new SpringValue(previewStartAbs, SPRING_DIRECT),
    endSpring: new SpringValue(previewEndAbs, SPRING_DIRECT),
    commitStartAbs: startAbs,
    commitEndAbs: endAbs,
    originStartAbs,
    originEndAbs,
  };
  ySettle.startSpring.setTarget(startAbs);
  ySettle.endSpring.setTarget(endAbs);
  ensureMotionLoop();
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0) return;
  const el = scrollEl.value;
  if (!el) return;
  const pt = contentPoint(e.clientX, e.clientY);

  // Click on axis / outside content while placing → abort
  if (!pt || pt.x < AXIS_WIDTH) {
    if (precision.phase !== "idle") abortPrecision();
    return;
  }

  const absMinutes = clampAbs(absMinutesAtContentY(pt.y));
  const hit = hitTestTarget(pt.x, pt.y);
  const isPrecision = createMethod.value === "precision";

  // Existing block: select + direct manip (never create)
  if (hit != null) {
    if (precision.phase !== "idle") abortPrecision();
    void select(hit.id);
    if (hit.zone === "play") {
      endArm = null;
      playHit.live = false;
      void update(hit.id, { end_at: DOING_END });
      invalidate();
      return;
    }
    const pendingEnd =
      hit.zone === "endpoint-end" || hit.zone === "dot";
    if (!pendingEnd) {
      beginManip(hit.id, hit.zone, absMinutes);
    }
    pointerOrigin = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      contentX: pt.x,
      contentY: pt.y,
      absMinutes,
      hitId: hit.id,
      hitZone: hit.zone,
      drawing: false,
      precisionHold: false,
      manipulating: !pendingEnd,
      pendingEndClick: pendingEnd,
    };
    lastPointerClientY = e.clientY;
    el.setPointerCapture(e.pointerId);
    el.classList.add("is-drawing");
    setHoverCursor(hit.zone);
    edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
    invalidate();
    return;
  }

  // Empty timeline
  endArm = null;
  playHit.live = false;
  void dismiss();
  hoverHit = null;

  if (isPrecision) {
    if (precision.phase === "idle" || precision.phase === "start_committed") {
      const nextPhase: PrecisionPhase =
        precision.phase === "idle" ? "holding_start" : "holding_end";
      if (nextPhase === "holding_start") {
        precision = {
          phase: "holding_start",
          startAbs: null,
          ghostAbs: snapAbsMinutes(absMinutes),
          startSpineX: null,
        };
      } else {
        precision.phase = "holding_end";
        precision.ghostAbs = snapAbsMinutes(absMinutes);
      }
      syncPrecisionBusy();
      ghostPointerContentX = pt.x;
      pointerOrigin = {
        pointerId: e.pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        contentX: pt.x,
        contentY: pt.y,
        absMinutes,
        hitId: null,
        hitZone: null,
        drawing: false,
        precisionHold: true,
        manipulating: false,
        pendingEndClick: false,
      };
      lastPointerClientY = e.clientY;
      lastPointerClientX = e.clientX;
      el.setPointerCapture(e.pointerId);
      el.classList.add("is-drawing");
      edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
      invalidate();
    }
    return;
  }

  // Draw mode
  if (precision.phase !== "idle") abortPrecision();

  pointerOrigin = {
    pointerId: e.pointerId,
    clientX: e.clientX,
    clientY: e.clientY,
    contentX: pt.x,
    contentY: pt.y,
    absMinutes,
    hitId: null,
    hitZone: null,
    drawing: true,
    precisionHold: false,
    manipulating: false,
    pendingEndClick: false,
  };
  lastPointerClientY = e.clientY;
  lastPointerClientX = e.clientX;
  ghostPointerContentX = pt.x;
  el.setPointerCapture(e.pointerId);
  preview = {
    startAbs: absMinutes,
    endAbs: absMinutes,
    spineX: clampGhostSpineX(pt.x, el.clientWidth),
  };
  el.classList.add("is-drawing");
  edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
  invalidate();
}

function onPointerMove(e: PointerEvent) {
  if (pointerOrigin && e.pointerId === pointerOrigin.pointerId) {
    lastPointerClientY = e.clientY;
    lastPointerClientX = e.clientX;
    if (pointerOrigin.drawing) {
      updateDrawPreviewFromClient(e.clientX, e.clientY);
      invalidate();
      return;
    }
    if (pointerOrigin.precisionHold) {
      updatePrecisionGhostFromClient(e.clientX, e.clientY);
      invalidate();
      return;
    }
    if (pointerOrigin.manipulating) {
      updateManipFromClient(e.clientX, e.clientY);
      setHoverCursor(pointerOrigin.hitZone);
      invalidate();
      return;
    }
    if (pointerOrigin.pendingEndClick) {
      const dx = e.clientX - pointerOrigin.clientX;
      const dy = e.clientY - pointerOrigin.clientY;
      if (Math.hypot(dx, dy) > DOT_DRAG_PX) {
        const ao = activities.value.find((a) => a.id === pointerOrigin!.hitId);
        const doing = ao && isDoingEnd(ao.end_at);
        const endZone = pointerOrigin.hitZone === "endpoint-end";
        if (doing && endZone) {
          return;
        }
        if (pointerOrigin.hitId != null && pointerOrigin.hitZone) {
          beginManip(
            pointerOrigin.hitId,
            pointerOrigin.hitZone,
            pointerOrigin.absMinutes,
          );
          pointerOrigin.manipulating = true;
          pointerOrigin.pendingEndClick = false;
          updateManipFromClient(e.clientX, e.clientY);
          invalidate();
        }
      }
      return;
    }
  }

  // Hover affordance when idle
  if (!pointerOrigin && precision.phase === "idle") {
    const pt = contentPoint(e.clientX, e.clientY);
    if (!pt || pt.x < AXIS_WIDTH) {
      if (hoverHit) {
        hoverHit = null;
        setHoverCursor(null);
        invalidate();
      }
      return;
    }
    const hit = hitTestTarget(pt.x, pt.y);
    const changed =
      hit?.id !== hoverHit?.id || hit?.zone !== hoverHit?.zone;
    if (changed) {
      hoverHit = hit;
      setHoverCursor(hit?.zone ?? null);
      invalidate();
    }
  }
}

async function finishDraw(origin: PointerOrigin, clientX: number, clientY: number) {
  const dx = clientX - origin.clientX;
  const dy = clientY - origin.clientY;
  const dist = Math.hypot(dx, dy);
  const pt = contentPoint(clientX, clientY);
  const host = scrollEl.value;
  const endRaw = pt
    ? clampAbs(absMinutesAtContentY(pt.y))
    : origin.absMinutes;
  const fromSpineX = clampGhostSpineX(
    pt?.x ?? origin.contentX,
    host?.clientWidth ?? 800,
  );

  const startAbs = snapAbsMinutes(origin.absMinutes);
  const endAbs = dist <= DOT_DRAG_PX ? startAbs : snapAbsMinutes(endRaw);

  try {
    // UTC encode; create path still clamps to <24h (T03).
    const encoded = encodeAbsSpan(startAbs, endAbs);
    const created = await create(encoded);
    beginSettleAfterCreate(
      created.id,
      aoLocalStartDate(encoded.start_at),
      fromSpineX,
    );
  } catch (err) {
    console.error("Draw create failed", err);
  }
  ghostPointerContentX = null;
  invalidate();
}

async function finishPrecisionHold(
  origin: PointerOrigin,
  clientX: number,
  clientY: number,
) {
  const pt = contentPoint(clientX, clientY);
  const host = scrollEl.value;
  const raw = pt
    ? clampAbs(absMinutesAtContentY(pt.y))
    : (precision.ghostAbs ?? origin.absMinutes);
  const snapped = snapAbsMinutes(raw);
  const spineX = clampGhostSpineX(
    pt?.x ?? origin.contentX,
    host?.clientWidth ?? 800,
  );

  if (precision.phase === "holding_start") {
    precision = {
      phase: "start_committed",
      startAbs: snapped,
      ghostAbs: null,
      startSpineX: spineX,
    };
    syncPrecisionBusy();
    invalidate();
    return;
  }

  if (precision.phase === "holding_end" && precision.startAbs != null) {
    // End may land on the next day (overnight) — encode, never swap.
    const encoded = encodeAbsSpan(precision.startAbs, snapped);
    const fromSpineX = spineX;
    abortPrecision();
    try {
      const created = await create(encoded);
      beginSettleAfterCreate(
        created.id,
        aoLocalStartDate(encoded.start_at),
        fromSpineX,
      );
    } catch (err) {
      console.error("Precision create failed", err);
    }
    invalidate();
  }
}

async function onPointerUp(e: PointerEvent) {
  if (!pointerOrigin || e.pointerId !== pointerOrigin.pointerId) return;
  const origin = pointerOrigin;
  pointerOrigin = null;
  preview = null;
  stopEdgeScroll();
  scrollEl.value?.classList.remove("is-drawing");

  if (origin.drawing) {
    await finishDraw(origin, e.clientX, e.clientY);
    setHoverCursor(null);
    return;
  }

  if (origin.precisionHold) {
    await finishPrecisionHold(origin, e.clientX, e.clientY);
    setHoverCursor(null);
    return;
  }

  if (origin.manipulating) {
    await commitManip();
    const pt = contentPoint(e.clientX, e.clientY);
    hoverHit = pt ? hitTestTarget(pt.x, pt.y) : null;
    setHoverCursor(hoverHit?.zone ?? null);
    invalidate();
    return;
  }

  if (origin.pendingEndClick && origin.hitId != null) {
    const dx = e.clientX - origin.clientX;
    const dy = e.clientY - origin.clientY;
    if (Math.hypot(dx, dy) <= DOT_DRAG_PX) {
      const ao = activities.value.find((a) => a.id === origin.hitId);
      if (ao && isDoingEnd(ao.end_at)) {
        if (endArm?.kind === "pause" && endArm.id === ao.id) {
          await update(ao.id, { end_at: new Date().toISOString() });
          endArm = null;
        } else {
          endArm = { kind: "pause", id: ao.id };
        }
      } else if (ao) {
        if (endArm?.kind === "play" && endArm.id === ao.id) {
          await update(ao.id, { end_at: DOING_END });
          endArm = null;
          playHit.live = false;
        } else {
          endArm = { kind: "play", id: ao.id };
        }
      }
    }
    invalidate();
    return;
  }
}

function onPointerCancel(e: PointerEvent) {
  if (!pointerOrigin || e.pointerId !== pointerOrigin.pointerId) return;
  const wasPrecision = pointerOrigin.precisionHold;
  const wasManip = pointerOrigin.manipulating;
  pointerOrigin = null;
  preview = null;
  if (wasManip) manip = null;
  // Drop in-flight Y settle without persisting (gesture cancelled).
  ySettle = null;
  stopEdgeScroll();
  scrollEl.value?.classList.remove("is-drawing");
  if (wasPrecision) abortPrecision();
  setHoverCursor(null);
  invalidate();
}

function onPointerLeave() {
  if (pointerOrigin) return;
  if (!hoverHit) return;
  hoverHit = null;
  setHoverCursor(null);
  invalidate();
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  if (endArm) {
    e.preventDefault();
    e.stopPropagation();
    endArm = null;
    playHit.live = false;
    invalidate();
    return;
  }
  if (precision.phase === "idle") return;
  e.preventDefault();
  e.stopPropagation();
  abortPrecision();
}

watch(scrollRequestId, () => {
  applyPendingScroll();
});

watch(zoomPercent, () => {
  invalidate();
  requestAnimationFrame(() => applyPendingScroll());
});

watch(dayPickActive, () => invalidate());

watch(axisChromeVisible, (visible, wasVisible) => {
  invalidate();
  // Reveal as soon as exit zoom hits restored rate — same load-in duration, earlier start.
  if (visible && wasVisible === false) {
    startAxisLoadIn();
  }
});

watch(contentHeight, () => invalidate());
watch(viewportHeight, () => {
  invalidate();
  requestAnimationFrame(() => applyPendingScroll());
});
watch(originDate, () => invalidate());
watch(activities, () => {
  syncLanePrefsFromActivities();
  invalidate();
}, { deep: true });
watch(selectedId, () => invalidate());
watch(createMethod, () => {
  if (precision.phase !== "idle") abortPrecision();
  invalidate();
});

onMounted(async () => {
  const el = scrollEl.value;
  if (!el) return;

  loadLanePrefsFromStorage();
  syncLanePrefsFromActivities();

  setViewportHeight(el.clientHeight);
  resizeObserver = new ResizeObserver(() => {
    setViewportHeight(el.clientHeight);
    invalidate();
  });
  resizeObserver.observe(el);

  el.addEventListener("scroll", onScroll, { passive: true });
  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("pointerdown", onPointerDown);
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerup", onPointerUp);
  el.addEventListener("pointercancel", onPointerCancel);
  el.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("keydown", onKeydown, true);

  await Promise.all([refresh(), loadCreateMethod()]);

  jumpToNow();
  requestAnimationFrame(() => {
    applyPendingScroll();
    invalidate();
    // Match DayRail: double-rAF then play (Settings → Home remounts Timeline).
    requestAnimationFrame(() => startAxisLoadIn());
  });

  nowTimer = setInterval(() => invalidate(), 30_000);
  nowClockTick.value += 1;
  nowClockTimer = setInterval(() => {
    nowClockTick.value += 1;
  }, 1000);
  rafId = requestAnimationFrame(loop);
  registerCreateAbort(abortIncompleteCreate);
});

onUnmounted(() => {
  registerCreateAbort(null);
  cancelAnimationFrame(rafId);
  stopEdgeScroll();
  stopMotionLoop();
  ySettle = null;
  laneSpineSprings.clear();
  joinScaleSprings.clear();
  joinScaleWasActive.clear();
  if (nowTimer) clearInterval(nowTimer);
  if (nowClockTimer) clearInterval(nowClockTimer);
  nowClockTimer = null;
  const el = scrollEl.value;
  if (el) {
    el.removeEventListener("scroll", onScroll);
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("pointerdown", onPointerDown);
    el.removeEventListener("pointermove", onPointerMove);
    el.removeEventListener("pointerup", onPointerUp);
    el.removeEventListener("pointercancel", onPointerCancel);
    el.removeEventListener("pointerleave", onPointerLeave);
  }
  window.removeEventListener("keydown", onKeydown, true);
  resizeObserver?.disconnect();
  precisionBusy.value = false;
});
</script>

<template>
  <div class="timeline-frame">
    <div ref="scrollEl" class="timeline-scroll">
      <div class="timeline-inner" :style="{ height: `${contentHeight}px` }">
        <canvas ref="canvasEl" class="timeline-canvas" />
      </div>
    </div>
    <NowClock :viewport-y="nowViewportY" :visible="clockVisible" />
    <NowMarkBar
      :viewport-y="nowViewportY"
      :visible="clockVisible"
      :busy="markBusy"
      @mark="createMarkAtOffset"
      @doing="createDoingNow"
    />
  </div>
</template>

<style scoped>
.timeline-frame {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.timeline-scroll {
  width: 100%;
  height: 100%;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--color-bg);
  cursor: crosshair;
  touch-action: pan-y;
  scrollbar-width: none;
}

.timeline-scroll::-webkit-scrollbar {
  width: 0;
  height: 0;
}

.timeline-scroll.is-drawing {
  user-select: none;
  cursor: crosshair;
}

.timeline-inner {
  position: relative;
  width: 100%;
}

.timeline-canvas {
  position: sticky;
  top: 0;
  left: 0;
  display: block;
  pointer-events: none;
}
</style>
