<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import NowCluster from "./NowCluster.vue";
import { useActivities } from "../../composables/useActivities";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { useCanvasGestures } from "../../composables/useCanvasGestures";
import { useCanvasMotion, type YSettleState } from "../../composables/useCanvasMotion";
import { useNowCluster } from "../../composables/useNowCluster";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
import {
  AXIS_WIDTH,
  BLOCK_INSET,
  DIAMOND_R,
  DOT_RADIUS,
  LANE0_GUTTER,
  LINE_STROKE_W,
  RING_STROKE_W,
  ROUND_CORNER_FRAC,
  SPINE_X,
  applyOverlapLaneSwap,
  applySoftJoinSnap,
  clampGhostSpineX,
  drawRoundedRect,
  hitTestSpans,
  laneSpineX,
  loadLanePrefs,
  paintAoBlock,
  paintHandles,
  paintStationRing,
  paintJunctionBridge,
  paintJunctionNode,
  resolveLaneSnap,
  saveLanePrefs,
  snapAbsMinutes,
  softJoinContextFromManip,
  syncLanePrefsById,
  type HitResult,
  type HitSpan,
  type ManipState,
} from "../../lib/timeline/canvasKit";
import { paintNowLine } from "../../lib/timeline/nowCluster";
import {
  JUNCTION_EPS,
  JOIN_TOLERANCE_MINUTES,
  junctionOmitFlags,
  layoutJunctions,
  type JunctionNode,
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
import { assignLanes } from "../../lib/timeline/laneLayout";
import {
  listLivePlanLinks,
  shiftPlanInstance,
} from "../../lib/db/planInstances";
import {
  createScrollCoast,
  wheelDeltaPixels,
} from "../../lib/timeline/inertialCoast";
import { prefersReducedMotion } from "../../lib/timeline/spring";
import {
  railLoadIn,
  railSlotLoadIn,
  railSlotLoadInDurationMs,
} from "../../lib/motion/railLoadIn";
import {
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
  todayLocal,
  yWithinDay,
} from "../../lib/timeline/timeMath";
import { registerCreateAbort } from "../../lib/desktop/homeBack";
import type { ActivityObject } from "../../lib/models/types";
import { TOTAL_DAYS } from "../../composables/useTimelineViewport";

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

type HomeHit = HitResult | { id: number; zone: "play" };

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
  jumpToDate,
  noteCanvasAtNow,
  clearCanvasAtNow,
  takePendingScroll,
} = useTimelineViewport();

const { activities, selectedId, refresh, create, select, dismiss, update } =
  useActivities();

const { createMethod, precisionBusy, load: loadCreateMethod } =
  useCreateMethod();

const route = useRoute();
const scrollEl = ref<HTMLElement | null>(null);
let canvasAlive = true;
const canvasEl = ref<HTMLCanvasElement | null>(null);

const {
  nowViewportY,
  clockVisible,
  markBusy,
  createMarkAtOffset,
  createDoingNow,
  startTicks: startNowTicks,
  stopTicks: stopNowTicks,
} = useNowCluster({
  originDate,
  zoomPercent,
  viewportHeight,
  scrollTop,
  getContentWidth: () => scrollEl.value?.clientWidth ?? 800,
  onCreated: (id, date, fromSpineX) =>
    beginSettleAfterCreate(id, date, fromSpineX),
  onInvalidate: () => invalidate(),
});

let rafId = 0;
let needsDraw = true;
/** Axis hour-label load-in (Settings→Home / day-pick exit); mirrors day-rail slots. */
let axisLoadInActive = false;
let axisLoadInStartMs = 0;
let axisLoadInUntilMs = 0;
/** Frozen `date|hour` → stagger index for the whole load-in (no remapping). */
let axisLoadInRoster: Map<string, number> | null = null;
let resizeObserver: ResizeObserver | null = null;
type EndArm = { kind: "play" | "pause"; id: number };
let endArm: EndArm | null = null;
const playHit = { x: 0, y: 0, r: 12, id: 0, live: false };
/** uuid → preferred column (survives reload; not forced by start-time queue). */
const LANE_PREF_STORAGE_KEY = "ttr.v21.lanePrefs";
const lanePrefsByUuid = new Map<string, number>();
const lanePrefsById = new Map<number, number>();
const planByActivity = new Map<number, number>();

async function refreshPlanLinks() {
  const rows = await listLivePlanLinks();
  planByActivity.clear();
  for (const row of rows) planByActivity.set(row.activity_id, row.instance_id);
}
/** id → preferred column for live packing (synced from uuid map + manip). */

const {
  preview,
  manip,
  hoverHit,
  precision,
  ghostPointerContentX,
  abortPrecision,
  abortIncompleteCreate,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
  stopEdgeScroll,
} = useCanvasGestures({
  clock: {
    absAtY: (y) => absMinutesAtContentY(y),
    snap: snapAbsMinutes,
    clamp: (abs) => clampAbs(abs),
    maxAbs: () => maxAbsMinutes(),
  },
  createMethod,
  precisionBusy,
  getScrollEl: () => scrollEl.value,
  hitTest: (x, y) => hitTestTarget(x, y),
  getSpan: (id) => {
    const ao = activities.value.find((a) => a.id === id);
    if (!ao) return null;
    const { startAbs, endAbs } = storedSpanAbs(ao);
    const layout = assignLanes(
      dayLaneSpanInputs(dayEntries(aoLocalStartDate(ao.start_at))),
    ).find((l) => l.id === id);
    const originLane = lanePrefsById.get(id) ?? layout?.lane ?? 0;
    return {
      startAbs,
      endAbs,
      originLane,
      keepDoing: isDoingEnd(ao.end_at),
    };
  },
  persist: async (startAbs, endAbs, reason) => {
    if (reason !== "create") return;
    const encoded = encodeAbsSpan(startAbs, endAbs);
    const created = await create(encoded);
    return { id: created.id };
  },
  onInvalidate: () => invalidate(),
  onSelect: (id) => {
    void select(id);
  },
  onEmptyDown: () => {
    endArm = null;
    playHit.live = false;
    void dismiss();
  },
  onCreated: (id, fromSpineX) => {
    const ao = activities.value.find((a) => a.id === id);
    if (!ao) return;
    beginSettleAfterCreate(id, aoLocalStartDate(ao.start_at), fromSpineX);
  },
  onCommitManip: (m) => commitManip(m),
  onBeginManip: (id) => {
    motion.abandonYSettleIfOther(id);
  },
  onManipPreview: () => motion.ensureMotionLoop(),
  onCancel: () => {
    motion.clearYSettle();
  },
  onSpecialHit: (id, zone) => {
    if (zone !== "play") return false;
    endArm = null;
    playHit.live = false;
    void update(id, { end_at: DOING_END });
    return true;
  },
  onPendingEndClick: async (id) => {
    const ao = activities.value.find((a) => a.id === id);
    if (ao && isDoingEnd(ao.end_at)) {
      if (endArm?.kind === "pause" && endArm.id === ao.id) {
        await update(ao.id, { end_at: new Date().toISOString() });
        endArm = null;
      } else {
        endArm = { kind: "pause", id: ao.id };
      }
      return true;
    }
    if (ao) {
      if (endArm?.kind === "play" && endArm.id === ao.id) {
        await update(ao.id, { end_at: DOING_END });
        endArm = null;
        playHit.live = false;
      } else {
        endArm = { kind: "play", id: ao.id };
      }
      return true;
    }
    return false;
  },
  blockEndDrag: (id) => {
    if (planByActivity.has(id)) return true;
    const ao = activities.value.find((a) => a.id === id);
    return !!(ao && isDoingEnd(ao.end_at));
  },
  blockStartDrag: (id) => planByActivity.has(id),
  setHoverCursor: (zone) => setHoverCursor(zone),
  onEdgeScroll: () => {
    const el = scrollEl.value;
    if (!el) return;
    setScrollTop(el.scrollTop);
    syncFocusedDateFromScroll();
  },
});

const motion = useCanvasMotion({
  onInvalidate: () => invalidate(),
  persistYSettle: (settled) => persistYSettle(settled),
  getManipId: () => manip.value?.id ?? null,
  getManipPreviewSpineX: () => manip.value?.previewSpineX ?? null,
});

function loadLanePrefsFromStorage() {
  lanePrefsByUuid.clear();
  for (const [uuid, lane] of loadLanePrefs(LANE_PREF_STORAGE_KEY)) {
    lanePrefsByUuid.set(uuid, lane);
  }
}

function saveLanePrefsToStorage() {
  saveLanePrefs(LANE_PREF_STORAGE_KEY, lanePrefsByUuid);
}

function syncLanePrefsFromActivities() {
  const next = syncLanePrefsById(lanePrefsByUuid, activities.value);
  lanePrefsById.clear();
  for (const [id, lane] of next) lanePrefsById.set(id, lane);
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
  const snapshot = assignLanes(
    dayLaneSpanInputs(entries).map((input) =>
      input.id === draggedId
        ? { ...input, preferredLane: previousLane }
        : input,
    ),
  );
  const packedLaneOf = new Map<number, number>();
  for (const l of snapshot) packedLaneOf.set(Number(l.id), l.lane);
  applyOverlapLaneSwap({
    draggedId,
    newLane,
    previousLane,
    spans: entries.map((en) => ({
      id: en.ao.id,
      start: en.seg.startMinutes,
      end: en.seg.endMinutes,
    })),
    prefOf: (id) => lanePrefsById.get(id),
    packedLaneOf,
    setPref: setLanePrefForAo,
  });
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
  const instanceId = planByActivity.get(settled.id);
  if (instanceId != null) {
    const deltaMin =
      Math.round(
        (settled.commitStartAbs - settled.originStartAbs) / SNAP_MINUTES,
      ) * SNAP_MINUTES;
    if (deltaMin === 0) return;
    try {
      await shiftPlanInstance(instanceId, deltaMin * 60_000);
      await refresh();
    } catch (err) {
      console.error("Plan shift failed", err);
    }
    return;
  }
  try {
    await persistSpan(settled.id, settled.commitStartAbs, settled.commitEndAbs);
  } catch (err) {
    console.error("Direct manip save failed", err);
  }
}

/** Spring to the commit span, or hold it when the drop is already there. */
function beginReleaseSettle(
  id: number,
  previewStartAbs: number,
  previewEndAbs: number,
  startAbs: number,
  endAbs: number,
  originStartAbs: number,
  originEndAbs: number,
) {
  const instant =
    prefersReducedMotion() ||
    (Math.abs(previewStartAbs - startAbs) < 0.05 &&
      Math.abs(previewEndAbs - endAbs) < 0.05);
  motion.beginYSettle({
    id,
    previewStartAbs: instant ? startAbs : previewStartAbs,
    previewEndAbs: instant ? endAbs : previewEndAbs,
    commitStartAbs: startAbs,
    commitEndAbs: endAbs,
    originStartAbs,
    originEndAbs,
  });
}

/**
 * Spine X for paint/hit: dragged AO follows pointer steplessly;
 * others spring toward lane target.
 *
 * One AO, one spring. A continuation is pinned to the chronological start
 * day's column, so the day split never aims that spring at a second lane.
 */
function spineXForAo(aoId: number, lane: number, animated = true): number {
  return motion.spineXForId(aoId, lane, animated);
}

function softJoinContextForManip(
  m: ManipState | null = manip.value,
) {
  return softJoinContextFromManip(m);
}

function joinScaleForNode(node: JunctionNode): number {
  return motion.joinScaleForNode(node);
}

function beginSettleAfterCreate(
  createdId: number,
  date: string,
  fromSpineX: number,
) {
  const lanes = assignLanes(dayLaneSpanInputs(dayEntries(date)));
  const layout = lanes.find((l) => l.id === createdId);
  if (!layout) return;
  motion.beginSettleToLane(createdId, fromSpineX, layout.lane);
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
    preview: readCssVar("--timeline-preview", "#2b6cb0"),
  };
}

/** Axis day stamp, en-GB style (e.g. "31 Jul"). */
function formatAxisDayMonth(iso: string): string {
  return parseLocalDate(iso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
}

function hitTestTarget(contentX: number, contentY: number): HomeHit | null {
  if (contentX < AXIS_WIDTH) return null;
  if (playHit.live && endArm?.kind === "play") {
    const dx = contentX - playHit.x;
    const dy = contentY - playHit.y;
    if (dx * dx + dy * dy <= playHit.r * playHit.r) {
      return { id: playHit.id, zone: "play" };
    }
  }
  if (!scrollEl.value) return null;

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

  const spans: HitSpan[] = [];
  for (const en of entries) {
    const layout = laneMap.get(en.ao.id);
    if (!layout) continue;
    const spineX = spineXForAo(en.ao.id, layout.lane, true);
    const full = spanMinutesFromDayStart(en, dayStartAbs);
    const y0 = dayTop + yOffsetForMinutes(full.start, zoom, vh);
    const y1 = dayTop + yOffsetForMinutes(full.end, zoom, vh);
    const topY = dayTop + yOffsetForMinutes(en.seg.startMinutes, zoom, vh);
    const botY = dayTop + yOffsetForMinutes(en.seg.endMinutes, zoom, vh);
    spans.push({
      id: en.ao.id,
      isDot: en.seg.isDot,
      spineX,
      y0,
      y1,
      bodyTop: topY,
      bodyBot: botY,
      topic: en.ao.topic || "untitled",
      endHitR: isDoingEnd(en.ao.end_at) ? DIAMOND_R + 6 : DOT_RADIUS + 6,
      startMinutes: full.start,
      endMinutes: full.end,
    });
  }

  return hitTestSpans(contentX, contentY, spans, {
    showExpand: (id) =>
      hoverHit.value?.id === id ||
      selectedId.value === id ||
      manip.value?.id === id,
  });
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

/** A′ storage encoding for an absolute span → UTC instants. */
function encodeAbsSpan(startAbs: number, endAbs: number) {
  const org = originDate.value;
  const a = fromAbsoluteMinutes(org, startAbs);
  const b = fromAbsoluteMinutes(org, endAbs);
  return encodeChronologicalSpan(org, a.date, a.minutes, b.date, b.minutes);
}

/** Wall-clock HH:MM. The day boundary is 00:00 of the new day, not 24:00. */
function clockLabel(abs: number): string {
  const minutes = fromAbsoluteMinutes(originDate.value, abs).minutes;
  if (Math.round(minutes) >= MINUTES_PER_DAY) return "00:00";
  return formatMinutesToTime(minutes);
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

function lineContainsNow(ao: ActivityObject): boolean {
  if (ao.deleted_at || isDoingEnd(ao.end_at)) return false;
  const start = Date.parse(ao.start_at);
  const end = Date.parse(ao.end_at);
  const now = Date.now();
  return end > start && start <= now && now < end;
}

/** One mix, 40% toward white. Same station paint as a normal disc — not a second stroke. */
function washPlanColour(fill: string): string {
  const m = /^#([0-9a-f]{6})$/i.exec(fill.trim());
  if (!m) return fill;
  const n = Number.parseInt(m[1], 16);
  const mix = (c: number) => Math.round(c * 0.6 + 255 * 0.4);
  const r = mix((n >> 16) & 255);
  const g = mix((n >> 8) & 255);
  const b = mix(n & 255);
  return `rgb(${r}, ${g}, ${b})`;
}

function paintWashedRail(
  ctx: CanvasRenderingContext2D,
  x: number,
  y0: number,
  y1: number,
  colour: string,
) {
  const top = Math.min(y0, y1);
  const bot = Math.max(y0, y1);
  if (bot - top < 0.5) return;
  ctx.strokeStyle = washPlanColour(colour);
  ctx.lineWidth = LINE_STROKE_W;
  ctx.lineCap = "butt";
  ctx.beginPath();
  ctx.moveTo(x, top);
  ctx.lineTo(x, bot);
  ctx.stroke();
}

function paintSelectRing(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  accent: string,
) {
  ctx.beginPath();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.arc(x, y, DOT_RADIUS + 3.5, 0, Math.PI * 2);
  ctx.stroke();
}

function liveSpanAbs(ao: ActivityObject): {
  startAbs: number;
  endAbs: number;
} {
  let startAbs: number;
  let endAbs: number;
  if (manip.value && manip.value.id === ao.id) {
    startAbs = manip.value.previewStartAbs;
    endAbs = manip.value.previewEndAbs;
  } else if (motion.getYSettle()?.id === ao.id) {
    const settled = motion.getYSettle()!;
    startAbs = settled.startSpring.value;
    endAbs = settled.endSpring.value;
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
      manip.value?.id === en.ao.id
        ? manip.value.previewLane
        : lanePrefsById.get(en.ao.id),
    fixedLane: en.seg.openTop
      ? packedLaneForAo(en.ao.id, en.startAbs)
      : undefined,
  }));
}

/** Packed column for the chronological start day (charge spine). */
function packedLaneForAo(aoId: number, startAbs: number): number {
  const date = fromAbsoluteMinutes(originDate.value, startAbs).date;
  const lanes = assignLanes(dayLaneSpanInputs(dayEntries(date)));
  return lanes.find((l) => l.id === aoId)?.lane ?? 0;
}

function setHoverCursor(zone: string | null) {
  const el = scrollEl.value;
  if (!el) return;
  if (manip.value) {
    el.style.cursor =
      manip.value.mode === "move" || manip.value.mode === "dot"
        ? "grabbing"
        : "ns-resize";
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
    openStart?: boolean;
    openEnd?: boolean;
    doing?: boolean;
    pauseArmed?: boolean;
    labelMaxW: number;
    c: ReturnType<typeof colors>;
  },
) {
  const { doing, pauseArmed, fill, c } = opts;
  paintAoBlock(ctx, {
    x: opts.x,
    y0: opts.y0,
    y1: opts.y1,
    isDot: opts.isDot,
    fill,
    topic: opts.topic,
    startLabel: opts.startLabel,
    endLabel: opts.endLabel,
    selected: opts.selected,
    ghost: opts.ghost,
    omitStartDisc: opts.omitStartDisc,
    omitEndDisc: opts.omitEndDisc,
    openStart: opts.openStart,
    openEnd: opts.openEnd,
    labelMaxW: opts.labelMaxW,
    c: { accent: c.accent, text: c.text, muted: c.muted },
    paintDoing:
      doing && !opts.isDot
        ? ({ cx, y0, y1, paintStart, paintEnd, alphaMul }) => {
            paintDoingChrome({
              ctx,
              colour: fill,
              cx,
              y0,
              y1,
              paintStart,
              paintEnd,
              pauseArmed: !!pauseArmed,
              selected: opts.selected,
              selectedAccent: c.accent,
              alphaMul,
              metrics: doingMetrics(),
            });
          }
        : undefined,
  });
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
  /** Start-day packed spine from this frame. Charge must not aim the spring elsewhere. */
  const chargeSpine = new Map<number, number>();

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

    ctx.fillStyle = c.surface;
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
      // Animated spine X via the AO that actually lives on this lane (not a partner).
      for (const node of junctionNodes) {
        node.cx = spineXForAo(node.ownerId, node.lane, true);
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
          x: spineXForAo(en.ao.id, layout.lane, true),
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
        const spine = spineXForAo(ao.id, layout.lane, true);
        if (!seg.openTop) chargeSpine.set(ao.id, spine);
        const x = spine - SPINE_X;
        const full = spanMinutesFromDayStart(en, dayStartAbs);
        const y0 = dayTop + yOffsetForMinutes(seg.startMinutes, zoom, vh);
        const y1 = dayTop + yOffsetForMinutes(seg.endMinutes, zoom, vh);
        const isDot = seg.isDot;
        const showHandles =
          hoverHit.value?.id === ao.id ||
          selectedId.value === ao.id ||
          manip.value?.id === ao.id;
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

        if (!isDoingEnd(ao.end_at)) {
          const nowAbs = absoluteMinutes(
            originDate.value,
            todayLocal(),
            minutesOfDay(),
          );
          const span = liveSpanAbs(ao);
          const yNow = yView(nowAbs);
          const yStart = Math.min(drawY0, drawY1);
          const yEnd = Math.max(drawY0, drawY1);
          const discAtStart = !omit.omitStart && !seg.openTop;
          const discAtEnd = !omit.omitEnd && !seg.openBottom;
          const colour = ao.colour || c.accent;
          const selected = selectedId.value === ao.id;
          if (isDot) {
            if (span.startAbs >= nowAbs && discAtStart) {
              paintStationRing(ctx, spine, drawY0, washPlanColour(colour), 1);
              if (selected) paintSelectRing(ctx, spine, drawY0, c.accent);
            }
          } else if (span.startAbs >= nowAbs) {
            paintWashedRail(ctx, spine, yStart, yEnd, colour);
            if (discAtStart) {
              paintStationRing(ctx, spine, drawY0, washPlanColour(colour), 1);
            }
            if (discAtEnd) {
              paintStationRing(ctx, spine, drawY1, washPlanColour(colour), 1);
            }
            if (selected) {
              if (discAtStart) paintSelectRing(ctx, spine, drawY0, c.accent);
              if (discAtEnd) paintSelectRing(ctx, spine, drawY1, c.accent);
            }
          } else if (span.startAbs < nowAbs && span.endAbs > nowAbs) {
            const futureTop = Math.max(yStart, yNow);
            const futureBot = yEnd;
            if (futureBot - futureTop > 0.5) {
              paintWashedRail(ctx, spine, futureTop, futureBot, colour);
            }
            if (discAtEnd) {
              paintStationRing(ctx, spine, drawY1, washPlanColour(colour), 1);
              if (selected) paintSelectRing(ctx, spine, drawY1, c.accent);
            }
            const yElapsedEnd = Math.min(drawY1, yNow);
            if (yElapsedEnd - drawY0 > 0.5) {
              const paintStart = !omit.omitStart && !seg.openTop;
              const paintEnd = Math.abs(yElapsedEnd - yNow) < 0.6;
              paintDoingChrome({
                ctx,
                colour: ao.colour || c.accent,
                cx: spine,
                y0: drawY0,
                y1: yElapsedEnd,
                paintStart,
                paintEnd,
                pauseArmed: false,
                selected: selectedId.value === ao.id,
                selectedAccent: c.accent,
                alphaMul: 1,
                metrics: doingMetrics(),
              });
              const prev = doingFrame.get(ao.id) ?? {
                wrapStart: false,
                wrapEnd: false,
                pauseArmed: false,
              };
              if (paintStart) prev.wrapStart = true;
              if (paintEnd) prev.wrapEnd = true;
              doingFrame.set(ao.id, prev);
            }
          }
        }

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

      const nowAbsJunction = absoluteMinutes(
        originDate.value,
        todayLocal(),
        minutesOfDay(),
      );
      for (const node of junctionNodes) {
        const ny = dayTop + yOffsetForMinutes(node.minutes, zoom, vh);
        const scale = joinScaleForNode(node);
        const futureNode = dayStartAbs + node.minutes >= nowAbsJunction;
        paintJunctionNode(
          ctx,
          node.cx,
          ny,
          futureNode
            ? {
                ...node,
                segments: node.segments.map((seg) => ({
                  ...seg,
                  colour: washPlanColour(seg.colour),
                })),
              }
            : node,
          scale,
        );
      }
    }

    if (isToday) {
      const nowY = dayTop + yWithinDay(minutesOfDay(), zoom, vh);
      if (nowY >= -4 && nowY <= cssH + 4) {
        paintNowLine(ctx, { cssW, nowY, color: c.now });
      }
    }
  }

  const keepIds = new Set<number>();
  const metrics = doingMetrics();
  const nowMs = performance.now();
  const nowAbsCharge = absoluteMinutes(
    originDate.value,
    todayLocal(),
    minutesOfDay(),
  );
  for (const ao of activities.value) {
    keepIds.add(ao.id);
    const sending = isDoingEnd(ao.end_at);
    const planted = !sending && lineContainsNow(ao);
    if (!sending && !planted && !hasDoingCharge(ao.id)) continue;
    const span = liveSpanAbs(ao);
    const spine =
      chargeSpine.get(ao.id) ??
      spineXForAo(ao.id, packedLaneForAo(ao.id, span.startAbs), true);
    const colour = ao.colour || c.accent;
    const frame = doingFrame.get(ao.id);
    const endAbs = planted ? nowAbsCharge : span.endAbs;
    paintDoingCharge({
      ctx,
      aoId: ao.id,
      colour,
      cx: spine,
      y0: yView(span.startAbs),
      y1: yView(endAbs),
      wrapStart: frame?.wrapStart ?? false,
      wrapEnd: frame?.wrapEnd ?? false,
      nowMs,
      metrics,
      sending: sending || planted,
    });
    if (sending && frame?.wrapEnd && frame.pauseArmed) {
      paintDoingPause(ctx, spine, yView(span.endAbs));
    }
  }
  pruneDoingCharge(keepIds);

  // Live chrome (draw ghost / manip indicator / precision) is painted in
  // absolute minutes so a gesture may cross midnight (T14).
  if (preview.value) {
    const spineX = clampGhostSpineX(preview.value.spineX, cssW);
    const x = spineX - SPINE_X;
    const a = Math.min(preview.value.startAbs, preview.value.endAbs);
    const b = Math.max(preview.value.startAbs, preview.value.endAbs);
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
  if (manip.value && manip.value.moved) {
    const m = manip.value;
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
  if (precision.value.phase !== "idle") {
    const ghostX = clampGhostSpineX(
      ghostPointerContentX.value ??
        precision.value.startSpineX ??
        AXIS_WIDTH + BLOCK_INSET + LANE0_GUTTER + SPINE_X,
      cssW,
    );
    const startX = clampGhostSpineX(precision.value.startSpineX ?? ghostX, cssW);

    if (
      precision.value.startAbs != null &&
      (precision.value.phase === "start_committed" ||
        precision.value.phase === "holding_end")
    ) {
      const sy = yView(precision.value.startAbs);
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
        `Start ${clockLabel(precision.value.startAbs)}`,
        startX + DOT_RADIUS + 10,
        sy,
      );
    }

    if (
      precision.value.ghostAbs != null &&
      (precision.value.phase === "holding_start" ||
        precision.value.phase === "holding_end")
    ) {
      const gy = yView(precision.value.ghostAbs);

      if (precision.value.phase === "holding_end" && precision.value.startAbs != null) {
        const sy = yView(precision.value.startAbs);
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

      const gLabel = clockLabel(precision.value.ghostAbs);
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
  if (precision.value.phase !== "idle") {
    const cue =
      precision.value.phase === "holding_start"
        ? "Precision · placing start — release to commit · Esc cancel"
        : precision.value.phase === "start_committed"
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
    activities.value.some(
      (a) => isDoingEnd(a.end_at) || hasDoingCharge(a.id) || lineContainsNow(a),
    )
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

const scrollCoast = createScrollCoast({
  blocked: () => dayPickActive.value,
  getTop: () => scrollEl.value?.scrollTop ?? scrollTop.value,
  getMax: () => {
    const el = scrollEl.value;
    if (!el) return 0;
    return Math.max(0, el.scrollHeight - el.clientHeight);
  },
  setTop: (top) => {
    const el = scrollEl.value;
    if (!el) return;
    el.scrollTop = top;
    setScrollTop(el.scrollTop);
    syncFocusedDateFromScroll();
    invalidate();
  },
});

watch(scrollRequestId, () => scrollCoast.stop());

function onCanvasPointerDown(e: PointerEvent) {
  scrollCoast.stop();
  onPointerDown(e);
}

function onWheel(e: WheelEvent) {
  if (e.ctrlKey || e.metaKey) {
    scrollCoast.stop();
    if (dayPickActive.value) return;
    e.preventDefault();
    const el = scrollEl.value;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const anchorY = e.clientY - rect.top;
    const direction = e.deltaY > 0 ? -1 : 1;
    nudgeZoom(direction, anchorY);
    invalidate();
    return;
  }
  if (dayPickActive.value || prefersReducedMotion()) return;
  e.preventDefault();
  scrollCoast.wheel(wheelDeltaPixels(e, scrollEl.value?.clientHeight ?? 800));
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


async function commitManip(m: ManipState) {
  if (!m) return;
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
  } = m;

  if (
    !moved &&
    !laneMoved &&
    previewStartAbs === originStartAbs &&
    previewEndAbs === originEndAbs
  ) {
    manip.value = null;
    return;
  }

  const org = originDate.value;
  // Lanes live per calendar day; the chronological start day owns the column.
  const laneDate = fromAbsoluteMinutes(
    org,
    Math.min(previewStartAbs, previewEndAbs),
  ).date;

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
    const snapLane = resolveLaneSnap(
      previewSpineX,
      {
        id,
        start: dragged?.seg.startMinutes ?? 0,
        end: dragged?.seg.endMinutes ?? 0,
      },
      others,
    );
    swapLanePrefsForOverlap(id, snapLane, originLane, entries);
    motion.beginSettleToLane(id, previewSpineX, snapLane);
  }

  if (planByActivity.has(id)) {
    if (mode === "move" || mode === "dot") {
      const deltaMin =
        Math.round((previewStartAbs - originStartAbs) / SNAP_MINUTES) *
        SNAP_MINUTES;
      const startAbs = originStartAbs + deltaMin;
      const endAbs = originEndAbs + deltaMin;
      const parked =
        deltaMin === 0 &&
        Math.abs(previewStartAbs - originStartAbs) < 0.05 &&
        Math.abs(previewEndAbs - originEndAbs) < 0.05;
      if (!parked) {
        beginReleaseSettle(
          id,
          previewStartAbs,
          previewEndAbs,
          startAbs,
          endAbs,
          originStartAbs,
          originEndAbs,
        );
      }
    }
    manip.value = null;
    return;
  }

  const joinDate = fromAbsoluteMinutes(
    org,
    mode === "resize-end" ? previewEndAbs : previewStartAbs,
  ).date;
  const joinDayStartAbs = absoluteMinutes(org, joinDate, 0);
  const joinEntries = dayEntries(joinDate);
  const joinLanes = assignLanes(dayLaneSpanInputs(joinEntries));
  const joinSpans = joinEntries.map((en) => {
    const full = spanMinutesFromDayStart(en, joinDayStartAbs);
    return {
      id: en.ao.id,
      start: full.start,
      end: full.end,
      colour: en.ao.colour || "#888",
      lane: joinLanes.find((l) => l.id === en.ao.id)?.lane ?? 0,
    };
  });
  const { startAbs, endAbs } = applySoftJoinSnap(
    m,
    joinDayStartAbs,
    joinSpans,
  );

  const parked =
    startAbs === originStartAbs &&
    endAbs === originEndAbs &&
    Math.abs(previewStartAbs - originStartAbs) < 0.05 &&
    Math.abs(previewEndAbs - originEndAbs) < 0.05;
  if (!parked) {
    beginReleaseSettle(
      id,
      previewStartAbs,
      previewEndAbs,
      startAbs,
      endAbs,
      originStartAbs,
      originEndAbs,
    );
  }
  manip.value = null;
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
  if (precision.value.phase === "idle") return;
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
  loadLanePrefsFromStorage();
  syncLanePrefsFromActivities();
  void refreshPlanLinks();
  invalidate();
}, { deep: true });
watch(selectedId, () => invalidate());
watch(createMethod, () => {
  if (precision.value.phase !== "idle") abortPrecision();
  invalidate();
});

onMounted(async () => {
  const el = scrollEl.value;
  if (!el) return;

  loadLanePrefsFromStorage();
  void refreshPlanLinks();
  syncLanePrefsFromActivities();

  setViewportHeight(el.clientHeight);
  resizeObserver = new ResizeObserver(() => {
    setViewportHeight(el.clientHeight);
    invalidate();
  });
  resizeObserver.observe(el);

  el.addEventListener("scroll", onScroll, { passive: true });
  el.addEventListener("wheel", onWheel, { passive: false });
  el.addEventListener("pointerdown", onCanvasPointerDown);
  el.addEventListener("pointermove", onPointerMove);
  el.addEventListener("pointerup", onPointerUp);
  el.addEventListener("pointercancel", onPointerCancel);
  el.addEventListener("pointerleave", onPointerLeave);
  window.addEventListener("keydown", onKeydown, true);

  await Promise.all([refresh(), loadCreateMethod()]);
  if (!canvasAlive) return;

  jumpToDate(todayLocal(), minutesOfDay());
  // `?ao=` is about to be cleared, which rebuilds Home. Leave the follow spring
  // for the canvas that stays up.
  const stayForFollow = route.query.ao == null;
  requestAnimationFrame(() => {
    if (!canvasAlive) return;
    applyPendingScroll();
    if (stayForFollow) noteCanvasAtNow();
    invalidate();
    // Match DayRail: double-rAF then play (Settings → Home remounts Timeline).
    requestAnimationFrame(() => {
      if (!canvasAlive) return;
      startAxisLoadIn();
    });
  });

  startNowTicks();
  rafId = requestAnimationFrame(loop);
  registerCreateAbort(abortIncompleteCreate);
});

onUnmounted(() => {
  canvasAlive = false;
  clearCanvasAtNow();
  registerCreateAbort(null);
  cancelAnimationFrame(rafId);
  stopEdgeScroll();
  motion.clearSprings();
  stopNowTicks();
  const el = scrollEl.value;
  if (el) {
    el.removeEventListener("scroll", onScroll);
    el.removeEventListener("wheel", onWheel);
    el.removeEventListener("pointerdown", onCanvasPointerDown);
    scrollCoast.dispose();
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
    <NowCluster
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
