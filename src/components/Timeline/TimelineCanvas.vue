<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import NowCluster from "./NowCluster.vue";
import { useActivities } from "../../composables/useActivities";
import { useCanvasShell, type ShellHooks } from "../../composables/useCanvasShell";
import type { YSettleState } from "../../composables/useCanvasMotion";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { useNowCluster } from "../../composables/useNowCluster";
import { usePlans } from "../../composables/usePlans";
import { TOTAL_DAYS, useTimelineViewport } from "../../composables/useTimelineViewport";
import {
  AXIS_WIDTH,
  DIAMOND_R,
  DOT_RADIUS,
  LINE_STROKE_W,
  RING_STROKE_W,
  ROUND_CORNER_FRAC,
} from "../../lib/timeline/canvasKit/metrics";
import { snapAbsMinutes } from "../../lib/timeline/canvasKit/clock";
import { canvasFont } from "../../lib/timeline/canvasKit/font";
import { HOME_LANES_KEY } from "../../lib/timeline/canvasKit/lanePrefs";
import type { GridDay } from "../../lib/timeline/canvasKit/axisLoadIn";
import type { CanvasEntry, LaneBand } from "../../lib/timeline/canvasKit/bands";
import type { EntryGeom, GridLine, GridStyle, PaintFrame } from "../../lib/timeline/canvasKit/paintPasses";
import { paintNowLine } from "../../lib/timeline/nowCluster";
import { JUNCTION_EPS } from "../../lib/timeline/junctionLayout";
import {
  absoluteMinutes,
  encodeChronologicalSpan,
  fromAbsoluteMinutes,
} from "../../lib/timeline/aoInterval";
import { DOING_END, doingMenu, isDoingEnd, type DoingMenuItem } from "../../lib/timeline/doing";
import { chargingIds, pruneDoingCharge } from "../../lib/timeline/doingPaint/charge";
import { paintDoingChrome, paintMenuButton } from "../../lib/timeline/doingPaint/chrome";
import type { DoingMetrics } from "../../lib/timeline/doingPaint/types";
import { chargeLive, paintCharges } from "../../lib/timeline/doingPaint/charges";
import { planDragCommit } from "../../lib/timeline/planMath";
import { paintPlanEntry, washNode, type DoingWrap } from "../../lib/timeline/planPaint";
import {
  addDays,
  dateAndMinutesAtY,
  dayHeightPx,
  formatHourLabel,
  formatMinutesToTime,
  MINUTES_PER_DAY,
  minutesOfDay,
  parseLocalDate,
  SNAP_MINUTES,
  todayLocal,
  yWithinDay,
} from "../../lib/timeline/timeMath";
import type { ActivityObject } from "../../lib/models/types";
import {
  buildDayIndex,
  dayEntriesFrom,
  storedSpanAbs as storedSpanFrom,
  type AbsSpan,
  type DayEntry,
} from "../../lib/timeline/dayIndex";

const viewport = useTimelineViewport();
const {
  originDate,
  zoomPercent,
  viewportHeight,
  contentHeight,
  scrollTop,
  jumpToDate,
  noteCanvasAtNow,
  clearCanvasAtNow,
} = viewport;

const {
  activities,
  selectedId,
  load,
  create,
  select,
  dismiss,
  update,
  startDoing,
  stopDoing,
  showSaveError,
} = useActivities();
const { linkOf, shift: shiftPlan } = usePlans();

const { createMethod, precisionBusy } = useCreateMethod();

const route = useRoute();
/**
 * A canvas created under `?ao=` is the one Home is about to replace (clearing the query
 * remounts Home), so it never takes the follow; decided now, not after an await (QA-N2).
 */
const createdForDeepLink = route.query.ao != null;
const scrollEl = ref<HTMLElement | null>(null);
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
  onCreated: (id, date, fromSpineX) => {
    shell.settleAfterCreate(id, absoluteMinutes(originDate.value, date, 0), fromSpineX);
  },
  onInvalidate: () => {
    shell.invalidate();
  },
});

const DOING_METRICS: DoingMetrics = {
  dotR: DOT_RADIUS,
  diamondR: DIAMOND_R,
  roundFrac: ROUND_CORNER_FRAC,
  lineW: LINE_STROKE_W,
  ringW: RING_STROKE_W,
};

/** The selected activity's mini menu button, as painted this frame (no separate armed state). */
const menuHit: { x: number; y: number; r: number; id: number; item: DoingMenuItem | null } = {
  x: 0,
  y: 0,
  r: 12,
  id: 0,
  item: null,
};

/** Axis day stamp, en-GB style (e.g. "31 Jul"). */
function formatAxisDayMonth(iso: string): string {
  return parseLocalDate(iso).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
  });
}

/** Absolute minutes from the viewport origin date for a content Y. */
function absMinutesAtContentY(contentY: number): number {
  const zoom = zoomPercent.value;
  const vh = Math.max(1, viewportHeight.value);
  const { date, minutes } = dateAndMinutesAtY(originDate.value, contentY, zoom, vh);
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
function storedSpanAbs(ao: ActivityObject): AbsSpan {
  return storedSpanFrom(ao, originDate.value);
}

/** Persist an absolute span as UTC start_at/end_at (create clamp <24h). */
async function persistSpan(id: number, startAbs: number, endAbs: number) {
  const encoded = encodeAbsSpan(startAbs, endAbs);
  const live = activities.value.find((a) => a.id === id);
  await update(id, {
    start_at: encoded.start_at,
    end_at: live && isDoingEnd(live.end_at) ? DOING_END : encoded.end_at,
  });
}

/** A plan member moved: the whole plan shifts by the snapped delta. */
async function shiftPlanBy(instanceId: number, settled: YSettleState) {
  const deltaMin = Math.round((settled.commitStartAbs - settled.originStartAbs) / SNAP_MINUTES) * SNAP_MINUTES;
  if (deltaMin === 0) return;
  try {
    await shiftPlan(instanceId, deltaMin * 60_000);
  } catch (err) {
    showSaveError(err, "Plan shift failed");
  }
}

/** Activities by the days they touch, rebuilt when the rows or the origin change (T40). */
const activityIndex = computed(() => buildDayIndex(activities.value, originDate.value));

function liveSpanAbs(ao: ActivityObject): AbsSpan {
  let startAbs: number;
  let endAbs: number;
  const m = shell.manip.value;
  const settle = shell.getYSettle();
  if (m && m.id === ao.id) {
    startAbs = m.previewStartAbs;
    endAbs = m.previewEndAbs;
  } else if (settle?.id === ao.id) {
    startAbs = settle.startSpring.value;
    endAbs = settle.endSpring.value;
  } else {
    const stored = storedSpanAbs(ao);
    if (isDoingEnd(ao.end_at)) return stored;
    startAbs = stored.startAbs;
    endAbs = stored.endAbs;
  }
  return { startAbs: Math.min(startAbs, endAbs), endAbs: Math.max(startAbs, endAbs) };
}

/** Activities whose span is not their stored one this frame: dragged, settling, Doing. */
function liveSpans(): { ao: ActivityObject; span: AbsSpan }[] {
  const index = activityIndex.value;
  const seen = new Set<number>();
  const live: { ao: ActivityObject; span: AbsSpan }[] = [];
  const add = (ao: ActivityObject | undefined) => {
    if (!ao || seen.has(ao.id)) return;
    seen.add(ao.id);
    live.push({ ao, span: liveSpanAbs(ao) });
  };
  const m = shell.manip.value;
  if (m) add(index.byId.get(m.id));
  const settle = shell.getYSettle();
  if (settle) add(index.byId.get(settle.id));
  for (const ao of index.doing) add(ao);
  return live;
}

/** AOs that touch `viewDate`, with their segment on that day (visible days only, T40). */
function dayEntries(viewDate: string): DayEntry[] {
  return dayEntriesFrom(activityIndex.value, originDate.value, viewDate, liveSpans());
}

/**
 * Activities that may paint a Doing charge this frame, in store order: every Doing, today's
 * lines (only they can contain now) and any charge still draining. Not the whole history (T40).
 */
function chargeCandidates(): ActivityObject[] {
  const index = activityIndex.value;
  const ids = new Set<number>(index.doing.map((a) => a.id));
  for (const en of index.byDate.get(todayLocal()) ?? []) ids.add(en.ao.id);
  for (const id of chargingIds()) if (index.byId.has(id)) ids.add(id);
  const pos = (id: number) => index.order.get(id) ?? 0;
  return [...ids].sort((a, b) => pos(a) - pos(b)).flatMap((id) => index.byId.get(id) ?? []);
}

// ── Lane bands: one per calendar day ─────────────────────────────────────────

/** Junction node / bridge belongs to the day it falls in (paint once). */
function junctionInDay(minutes: number): boolean {
  return minutes >= -JUNCTION_EPS && minutes < MINUTES_PER_DAY - JUNCTION_EPS;
}

function toEntry(en: DayEntry): CanvasEntry<ActivityObject> {
  return {
    id: en.ao.id,
    uuid: en.ao.uuid,
    row: en.ao,
    colour: en.ao.colour ?? "",
    topic: en.ao.topic,
    startAbs: en.startAbs,
    endAbs: en.endAbs,
    seg: en.seg,
    endHitR: isDoingEnd(en.ao.end_at) ? DIAMOND_R + 6 : DOT_RADIUS + 6,
  };
}

/** One calendar day: its activities, packed in their own lanes, minutes from its midnight. */
function dayBand(dayIndex: number, dayStartAbs: number, dayTop: number, dayH: number): LaneBand<ActivityObject> {
  return {
    days: [{ index: dayIndex, top: dayTop }],
    dayStartAbs,
    entries: dayEntries(addDays(originDate.value, dayIndex)).map(toEntry),
    ownsJunction: junctionInDay,
    yAt: (minutes) => dayTop + (minutes / MINUTES_PER_DAY) * dayH,
  };
}

function gridDays(top: number, cssH: number, dayH: number, margin: number): GridDay[] {
  const first = Math.max(0, Math.floor(top / dayH) - margin);
  const last = Math.min(Math.ceil((top + cssH) / dayH) + margin, TOTAL_DAYS);
  const days: GridDay[] = [];
  for (let index = first; index < last; index++) days.push({ index, top: index * dayH - top });
  return days;
}

/** The day that owns absolute minute `abs` (lanes live per calendar day). */
function bandAtAbs(abs: number): LaneBand<ActivityObject> {
  const date = fromAbsoluteMinutes(originDate.value, abs).date;
  const dayStartAbs = absoluteMinutes(originDate.value, date, 0);
  const dayIndex = dayStartAbs / MINUTES_PER_DAY;
  const dayH = dayHeightPx(zoomPercent.value, Math.max(1, viewportHeight.value));
  return dayBand(dayIndex, dayStartAbs, dayIndex * dayH, dayH);
}

// ── Grid ────────────────────────────────────────────────────────────────────

const MAJOR_LINE: GridLine = { stroke: "border", alpha: 0.95, width: 1.25, dash: [] };
const MINOR_LINE: GridLine = { stroke: "ghost", alpha: 0.55, width: 1, dash: [3, 5] };

/** Quarter lines solid, others dotted; day-pick keeps only midnight (solid) and quarters (dotted). */
function homeHourLine(frame: PaintFrame, hour: number): GridLine | null {
  const isMajor = hour % 6 === 0;
  if (!frame.dayPick) return isMajor ? MAJOR_LINE : MINOR_LINE;
  if (!isMajor) return null;
  return hour === 0 || hour === 24 ? MAJOR_LINE : MINOR_LINE;
}

/** Day stamp in the axis beside 00:00 (no header band in content). */
function paintDayStamp(frame: PaintFrame, dayIndex: number, y: number) {
  const { ctx, c } = frame;
  const date = addDays(originDate.value, dayIndex);
  ctx.fillStyle = date === frameToday ? c.accent : c.text;
  ctx.font = canvasFont(11, 700);
  ctx.fillText(formatAxisDayMonth(date), AXIS_WIDTH - 10, y + 15);
  ctx.fillStyle = c.muted;
  ctx.font = canvasFont(11);
  ctx.fillText(date.slice(0, 4), AXIS_WIDTH - 10, y + 27);
}

const homeGrid: GridStyle = {
  labelKey: (dayIndex, hour) => `${addDays(originDate.value, dayIndex)}|${hour}`,
  labelText: (_dayIndex, hour) => formatHourLabel(hour),
  hourLine: (frame, _dayIndex, hour) => homeHourLine(frame, hour),
  dayBottomWidth: () => 1.75,
  dayStamp: paintDayStamp,
};

// ── Home chrome: Doing, plan wash, mini menu, now line, charges ──────────────

let frameToday = "";
let frameNowAbs = 0;
/** Doing ends painted this frame, which the charge wraps. */
let doingWraps = new Map<number, DoingWrap>();
/** Start-day spine from this frame. A charge must not aim the spring elsewhere. */
let chargeSpine = new Map<number, number>();

function addWrap(id: number, wrap: DoingWrap) {
  const prev = doingWraps.get(id) ?? { wrapStart: false, wrapEnd: false };
  if (wrap.wrapStart) prev.wrapStart = true;
  if (wrap.wrapEnd) prev.wrapEnd = true;
  doingWraps.set(id, prev);
}

function doingBlock(frame: PaintFrame, en: CanvasEntry<ActivityObject>, selected: boolean) {
  if (!isDoingEnd(en.row.end_at) || en.seg.isDot) return undefined;
  const colour = en.colour || frame.c.accent;
  return (a: { cx: number; y0: number; y1: number; paintStart: boolean; paintEnd: boolean; alphaMul: number }) =>
    paintDoingChrome({
      ctx: frame.ctx,
      colour,
      ...a,
      selected,
      selectedAccent: frame.c.select,
      metrics: DOING_METRICS,
    });
}

/** Mini menu: shown with the selection, left of the end (play / pause per doingMenu). */
function paintMenu(frame: PaintFrame, en: CanvasEntry<ActivityObject>, geom: EntryGeom, discAtEnd: boolean) {
  if (selectedId.value !== en.id || !discAtEnd) return;
  const [item] = doingMenu(en.row, { inPlan: linkOf(en.id) != null });
  if (!item) return;
  const y = geom.isDot ? geom.drawY0 : geom.drawY1;
  const hit = paintMenuButton(frame.ctx, item, geom.spine, y, en.colour || frame.c.accent, DOING_METRICS);
  Object.assign(menuHit, { x: hit.x, y: hit.y + frame.top, r: hit.r, id: en.id, item });
}

function paintEntryChrome(frame: PaintFrame, en: CanvasEntry<ActivityObject>, geom: EntryGeom) {
  if (!en.seg.openTop) chargeSpine.set(en.id, geom.spine);
  const discAtStart = !geom.omitStart && !en.seg.openTop;
  const discAtEnd = !geom.omitEnd && !en.seg.openBottom;
  if (isDoingEnd(en.row.end_at)) {
    addWrap(en.id, { wrapStart: discAtStart, wrapEnd: discAtEnd });
  } else {
    const span = liveSpanAbs(en.row);
    const wrap = paintPlanEntry(frame.ctx, {
      spine: geom.spine,
      drawY0: geom.drawY0,
      drawY1: geom.drawY1,
      isDot: geom.isDot,
      discAtStart,
      discAtEnd,
      startAbs: span.startAbs,
      endAbs: span.endAbs,
      nowAbs: frameNowAbs,
      yNow: frame.yView(frameNowAbs),
      colour: en.colour || frame.c.accent,
      selected: selectedId.value === en.id,
      selectAccent: frame.c.select,
      metrics: DOING_METRICS,
    });
    if (wrap) addWrap(en.id, wrap);
  }
  paintMenu(frame, en, geom, discAtEnd);
}

function paintNowLineIn(frame: PaintFrame, band: LaneBand<ActivityObject>) {
  const day = band.days[0];
  if (!day || addDays(originDate.value, day.index) !== frameToday) return;
  const nowY = day.top + yWithinDay(minutesOfDay(), frame.zoom, frame.vh);
  if (nowY >= -4 && nowY <= frame.cssH + 4) paintNowLine(frame.ctx, { cssW: frame.cssW, nowY, color: frame.c.now });
}

function paintHomeCharges(frame: PaintFrame) {
  paintCharges({
    ctx: frame.ctx,
    candidates: chargeCandidates(),
    liveSpan: liveSpanAbs,
    spineX: (ao, startAbs) => chargeSpine.get(ao.id) ?? shell.spineXForId(ao.id, shell.packedLane(ao.id, startAbs), true),
    wrapOf: (id) => doingWraps.get(id),
    yView: frame.yView,
    nowAbs: frameNowAbs,
    nowMs: performance.now(),
    colourFallback: frame.c.accent,
    metrics: DOING_METRICS,
  });
  pruneDoingCharge(activityIndex.value.byId); // charges of deleted activities go
}

const homeHooks: ShellHooks<ActivityObject> = {
  beginFrame: () => {
    menuHit.item = null;
    doingWraps = new Map();
    chargeSpine = new Map();
    frameToday = todayLocal();
    frameNowAbs = absoluteMinutes(originDate.value, frameToday, minutesOfDay());
  },
  blockDoing: doingBlock,
  afterEntry: paintEntryChrome,
  nodeColours: (node, band) => (band.dayStartAbs + node.minutes >= frameNowAbs ? washNode(node) : node),
  afterBand: paintNowLineIn,
  afterBodies: paintHomeCharges,
};

const shell = useCanvasShell<ActivityObject>({
  scrollEl,
  canvasEl,
  camera: { ...viewport, syncFocusedFromScroll: viewport.syncFocusedDateFromScroll },
  clock: {
    absAtY: absMinutesAtContentY,
    snap: snapAbsMinutes,
    clamp: clampAbs,
    maxAbs: maxAbsMinutes,
  },
  contentYAtAbs: (abs, dayH) => (abs / MINUTES_PER_DAY) * dayH,
  bands: {
    gridDays,
    paintBands: (top, cssH, dayH) =>
      gridDays(top, cssH, dayH, 1).map((day) => dayBand(day.index, day.index * MINUTES_PER_DAY, day.top, dayH)),
    bandAtY: (contentY, dayH) => {
      const dayIndex = Math.floor(contentY / dayH);
      return dayBand(dayIndex, dayIndex * MINUTES_PER_DAY, dayIndex * dayH, dayH);
    },
    bandAtAbs,
  },
  grid: homeGrid,
  stamp: clockLabel,
  lanesKey: HOME_LANES_KEY,
  createMethod,
  precisionBusy,
  selectedId: () => selectedId.value,
  storedSpan: (id) => {
    const ao = activities.value.find((a) => a.id === id);
    if (!ao) return null;
    const { startAbs, endAbs } = storedSpanAbs(ao);
    return { startAbs, endAbs, uuid: ao.uuid, keepDoing: isDoingEnd(ao.end_at) };
  },
  persistCreate: async (startAbs, endAbs) => {
    const created = await create(encodeAbsSpan(startAbs, endAbs));
    return { id: created.id };
  },
  persistSettle: async (settled) => {
    const instanceId = linkOf(settled.id);
    if (instanceId != null) {
      await shiftPlanBy(instanceId, settled);
      return;
    }
    try {
      await persistSpan(settled.id, settled.commitStartAbs, settled.commitEndAbs);
    } catch (err) {
      showSaveError(err, "Direct manip save failed");
    }
  },
  // A plan member moves the whole plan: snapped delta, no soft join; its ends don't resize.
  commitSnap: (m) => (linkOf(m.id) == null ? null : planDragCommit(m)),
  onSelect: (id) => {
    void select(id);
  },
  onEmptyDown: () => {
    void dismiss();
  },
  onCreated: (id, fromSpineX) => {
    const ao = activities.value.find((a) => a.id === id);
    if (!ao) return;
    shell.settleAfterCreate(id, storedSpanAbs(ao).startAbs, fromSpineX);
  },
  hitFirst: (contentX, contentY) => {
    if (menuHit.item == null) return null;
    const dx = contentX - menuHit.x;
    const dy = contentY - menuHit.y;
    return dx * dx + dy * dy <= menuHit.r * menuHit.r ? { id: menuHit.id, zone: "menu" } : null;
  },
  onSpecialHit: (id, zone) => {
    if (zone !== "menu" || menuHit.item == null || id !== selectedId.value) return false;
    if (menuHit.item === "play") {
      startDoing(id).catch((e) => showSaveError(e, "Start Doing failed"));
    } else {
      stopDoing(id).catch((e) => showSaveError(e, "Stop Doing failed"));
    }
    return true;
  },
  blockEndDrag: (id) => {
    if (linkOf(id) != null) return true;
    const ao = activities.value.find((a) => a.id === id);
    return !!(ao && isDoingEnd(ao.end_at));
  },
  blockStartDrag: (id) => linkOf(id) != null,
  keepDrawing: () => chargeLive(chargeCandidates()),
  hooks: homeHooks,
});

watch(originDate, () => shell.invalidate());
// Shallow: the store replaces the array on every change. Lane prefs are re-read
// because insert-group copies lanes into storage (local read, no IPC).
watch(activities, () => {
  shell.reloadLanePrefs();
  shell.invalidate();
});

onMounted(async () => {
  shell.reloadLanePrefs();
  shell.attach();

  await load(); // Home's read, already in flight
  if (!shell.isAlive()) return;

  jumpToDate(todayLocal(), minutesOfDay());
  // `?ao=` is about to be cleared, which rebuilds Home. Leave the follow spring
  // for the canvas that stays up.
  const stayForFollow = !createdForDeepLink;
  shell.reveal(() => {
    if (stayForFollow) noteCanvasAtNow();
  });

  startNowTicks();
  shell.startLoop();
});

onUnmounted(() => {
  clearCanvasAtNow();
  stopNowTicks();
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
