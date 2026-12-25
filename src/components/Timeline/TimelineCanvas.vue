<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useRoute } from "vue-router";
import CanvasViewport from "./CanvasViewport.vue";
import NowCluster from "./NowCluster.vue";
import StationOverlay from "./StationOverlay.vue";
import { useActivities } from "../../composables/useActivities";
import { useHomeReview } from "../../composables/useHomeReview";
import { useCanvasShell, type ShellHooks } from "../../composables/useCanvasShell";
import { canvasViewport, useCanvasHost } from "../../composables/useCanvasHost";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { useGapLimit } from "../../composables/useGapLimit";
import { useNowCluster, currentTime } from "../../composables/useNowCluster";
import { usePlans } from "../../composables/usePlans";
import { deleteActivity, type DeleteChoice } from "../../composables/deleteActivity";
import { HOME_HISTORY } from "../../composables/canvasHistory";
import { utcIsoToLocalParts } from "../../lib/timeline/aoInterval";
import { TOTAL_DAYS, useTimelineViewport } from "../../composables/useTimelineViewport";
import {
  AXIS_WIDTH,
  DOING_HEAD_R,
  DOT_RADIUS,
  LINE_STROKE_W,
  RING_STROKE_W,
  ROUND_CORNER_FRAC,
} from "../../lib/timeline/canvasKit/metrics";
import { canvasFont } from "../../lib/timeline/canvasKit/font";
import type { GridDay } from "../../lib/timeline/canvasKit/axisLoadIn";
import { visibleGridDays, type CanvasEntry, type LaneBand } from "../../lib/timeline/canvasKit/bands";
import { MAJOR_LINE, MINOR_LINE, type EntryGeom, type GridLine, type GridStyle, type PaintFrame } from "../../lib/timeline/canvasKit/paintPasses";
import type { Pt } from "../../lib/timeline/linePath";
import { laneSpineX } from "../../lib/timeline/canvasKit/laneGeometry";
import { paintNowLine } from "../../lib/timeline/nowCluster";
import { JUNCTION_EPS } from "../../lib/timeline/junctionLayout";
import {
  absoluteMinutes,
  encodeChronologicalSpan,
  fromAbsoluteMinutes,
} from "../../lib/timeline/aoInterval";
import { DOING_END, canStartDoing, isDoingEnd } from "../../lib/timeline/doing";
import { pruneDoingCharge } from "../../lib/timeline/doingPaint/charge";
import { paintDoingChrome } from "../../lib/timeline/doingPaint/chrome";
import { headAt } from "../../lib/timeline/doingPaint/geometry";
import type { ArrowHead, DoingMetrics } from "../../lib/timeline/doingPaint/types";
import { chargeLive, paintCharges } from "../../lib/timeline/doingPaint/charges";
import { paintPlanMark } from "../../lib/timeline/planMark";
import { planDragCommit, ongoing, resolveFocus, type FocusChoice } from "../../lib/timeline/planMath";
import { paintPlanEntry, washNode, washPlanColour, type DoingWrap } from "../../lib/timeline/planPaint";
import {
  addDays,
  dateAndMinutesAtY,
  dayHeightPx,
  formatHourLabel,
  formatMinutesToTime,
  MINUTES_PER_DAY,
  minutesOfDay,
  parseLocalDate,
  todayLocal,
  yWithinDay,
} from "../../lib/timeline/timeMath";
import type { ActivityObject } from "../../lib/models/types";
import { heldWrites, stationFields } from "../../lib/timeline/stationMoves";
import {
  buildDayIndex,
  dayEntriesFrom,
  storedSpanAbs as storedSpanFrom,
  type AbsSpan,
  type DayEntry,
} from "../../lib/timeline/dayIndex";

const viewport = useTimelineViewport();
const review = useHomeReview();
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
  newName,
  load,
  create,
  select,
  dismiss,
  hold,
  holdMany,
  startDoing,
  stopDoing,
  showSaveError,
} = useActivities();
const { linkOf, holdShift, plans, planOf } = usePlans();
const choice = ref<FocusChoice>();
const timer = computed(() => resolveFocus(activities.value, plans.value, currentTime.value.getTime(), choice.value));
const focused = computed(() => timer.value?.id);
const selectedPlan = computed(() => selectedId.value == null ? null : linkOf(selectedId.value));
function focusAction(id: number) {
  const row = activityIndex.value.byId.get(id);
  if (!row || !ongoing(row, currentTime.value.getTime())) return;
  return timer.value?.manual && focused.value === id ? "release" as const : "focus" as const;
}
watch(timer, next => { if (!next?.manual) choice.value = undefined; });

const { createMethod, precisionBusy } = useCreateMethod();
const { gapHours } = useGapLimit();

const route = useRoute();
/**
 * A canvas created under `?ao=` is the one Home is about to replace (clearing the query
 * remounts Home), so it never takes the follow; decided now, not after an await (QA-N2).
 */
const createdForDeepLink = route.query.ao != null;
const { host, scrollEl, canvasEl } = canvasViewport();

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
  onInvalidate: () => {
    shell.invalidate();
  },
});

const DOING_METRICS: DoingMetrics = {
  dotR: DOT_RADIUS,
  headR: DOING_HEAD_R,
  roundFrac: ROUND_CORNER_FRAC,
  lineW: LINE_STROKE_W,
  ringW: RING_STROKE_W,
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

/** A span as an activity's fields: a Doing's open end stays open. */
function spanFields(id: number, startAbs: number, endAbs: number) {
  const encoded = encodeAbsSpan(startAbs, endAbs);
  const live = activities.value.find((a) => a.id === id);
  return { start_at: encoded.start_at, end_at: live && isDoingEnd(live.end_at) ? DOING_END : encoded.end_at };
}

/** Drops, columns and junction moves, held in the activities' position sessions (V3.4 T68; one copy, T71). */
const writes = heldWrites({
  hold,
  holdMany,
  fields: spanFields,
  partnerOf: (id) => activities.value.find((a) => a.id === id),
});


/** Activities by the days they touch, rebuilt when the rows or the origin change (T40). */
const activityIndex = computed(() => buildDayIndex(activities.value, originDate.value));

/** An activity's span this frame: dragged or settling (from the shell), else stored. */
function liveSpanAbs(ao: ActivityObject): AbsSpan {
  const moving = shell.movingSpan(ao.id);
  if (moving) return moving;
  const stored = storedSpanAbs(ao);
  if (isDoingEnd(ao.end_at)) return stored;
  return { startAbs: Math.min(stored.startAbs, stored.endAbs), endAbs: Math.max(stored.startAbs, stored.endAbs) };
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
  for (const id of shell.movingIds()) add(index.byId.get(id)); // settling, sliding or growing (T62 A13)
  for (const ao of index.doing) add(ao);
  return live;
}

/** AOs that touch `viewDate`, with their segment on that day (visible days only, T40). */
function dayEntries(viewDate: string): DayEntry[] {
  return dayEntriesFrom(activityIndex.value, originDate.value, viewDate, liveSpans());
}

function chargeCandidates(): ActivityObject[] {
  const row = focused.value == null ? null : activityIndex.value.byId.get(focused.value);
  return row ? [row] : [];
}

// ── Lane bands: one per calendar day ─────────────────────────────────────────

/** Junction node / bridge belongs to the day it falls in (paint once). */
function junctionInDay(minutes: number): boolean {
  return minutes >= -JUNCTION_EPS && minutes < MINUTES_PER_DAY - JUNCTION_EPS;
}

function toEntry(en: DayEntry): CanvasEntry<ActivityObject> {
  const dim = review.filter.value != null && !review.matches(en.ao)
    && en.ao.id !== selectedId.value && en.ao.id !== review.hovered.value;
  return {
    id: en.ao.id,
    row: en.ao,
    colour: dim ? washPlanColour(en.ao.colour ?? "") : en.ao.colour ?? "",
    topic: newName.value?.id === en.ao.id ? newName.value.topic.trim() || en.ao.topic : en.ao.topic,
    startAbs: en.startAbs,
    endAbs: en.endAbs,
    seg: en.seg,
    startCol: en.ao.start_col,
    endCol: en.ao.end_col,
    turnMin: en.ao.turn_min,
    startSlot: en.ao.start_slot,
    endSlot: en.ao.end_slot,
    endHitR: isDoingEnd(en.ao.end_at) ? DOING_HEAD_R + 6 : DOT_RADIUS + 6,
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
  return visibleGridDays(top, cssH, dayH, margin, { offsetPx: 0, dayCount: TOTAL_DAYS });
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

// ── Home chrome: Doing, plan wash, now line, charges ──────────────────────────

let frameToday = "";
let frameNowAbs = 0;
/** Doing ends painted this frame, which the charge wraps. */
let doingWraps = new Map<number, DoingWrap>();
/** The Doing heads on the now line this frame (Doings and running plans): the line breaks round each (T51 Q9). */
let nowHeads: ArrowHead[] = [];
/** Selection marks of Doings and running plans, drawn after the pulse and trucks (T51 F2). */
let pendingSelections: ((ctx: CanvasRenderingContext2D) => void)[] = [];
const deferSelection = (paint: (ctx: CanvasRenderingContext2D) => void) => {
  pendingSelections.push(paint);
};
/** Start-day spine from this frame. A charge must not aim the spring elsewhere. */
let chargeSpine = new Map<number, number>();
/** A turned Line's path from this frame, for its charge (V3.4 T62). */
let chargeRail = new Map<number, Pt[]>();

/** An entry's Doing head at `y`, as `doingPaint` draws it. */
const headOn = (geom: EntryGeom, y: number) => headAt(geom.rail, geom.spine, y, DOING_HEAD_R);

function addWrap(id: number, wrap: DoingWrap) {
  const prev = doingWraps.get(id) ?? { wrapStart: false, wrapEnd: false };
  if (wrap.wrapStart) prev.wrapStart = true;
  if (wrap.wrapEnd) prev.wrapEnd = true;
  doingWraps.set(id, prev);
}

function doingBlock(frame: PaintFrame, en: CanvasEntry<ActivityObject>, selected: boolean) {
  if (en.id !== focused.value || !isDoingEnd(en.row.end_at) || en.seg.isDot) return undefined;
  const colour = en.colour || frame.c.accent;
  return (a: { cx: number; y0: number; y1: number; paintStart: boolean; paintEnd: boolean; alphaMul: number }) =>
    paintDoingChrome({
      ctx: frame.ctx,
      colour,
      ...a,
      selected,
      selectedAccent: frame.c.select,
      shadowColour: frame.c.shadow,
      metrics: DOING_METRICS,
      deferSelection,
    });
}

function markPlan(frame: PaintFrame, en: CanvasEntry<ActivityObject>, geom: EntryGeom) {
  const plan = linkOf(en.id);
  if (plan == null) return;
  const highlight = selectedPlan.value === plan;
  const ink = highlight ? frame.c.select : en.colour || frame.c.accent;
  paintPlanMark(frame.ctx, geom, ink, highlight, selectedId.value === en.id && !en.seg.openTop);
}

function paintEntryChrome(frame: PaintFrame, en: CanvasEntry<ActivityObject>, geom: EntryGeom) {
  if (!en.seg.openTop) chargeSpine.set(en.id, geom.spine);
  if (geom.rail) chargeRail.set(en.id, geom.rail);
  const discAtStart = !geom.omitStart && !en.seg.openTop;
  const discAtEnd = !geom.omitEnd && !en.seg.openBottom;
  markPlan(frame, en, geom);
  if (isDoingEnd(en.row.end_at)) {
    if (en.id !== focused.value) return;
    addWrap(en.id, { wrapStart: discAtStart, wrapEnd: discAtEnd });
    if (discAtEnd) nowHeads.push(headOn(geom, geom.drawY1));
  } else {
    const span = liveSpanAbs(en.row);
    const wrap = paintPlanEntry(frame.ctx, {
      spine: geom.spine,
      rail: geom.rail,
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
      quiet: en.id !== focused.value,
      selectAccent: frame.c.select,
      shadowColour: frame.c.shadow,
      metrics: DOING_METRICS,
      deferSelection,
    });
    if (wrap) addWrap(en.id, wrap);
    if (wrap?.wrapEnd) nowHeads.push(headOn(geom, frame.yView(frameNowAbs)));
  }
}

function paintNowLineIn(frame: PaintFrame, band: LaneBand<ActivityObject>) {
  const day = band.days[0];
  if (!day || addDays(originDate.value, day.index) !== frameToday) return;
  const nowY = day.top + yWithinDay(minutesOfDay(), frame.zoom, frame.vh);
  if (nowY >= -4 && nowY <= frame.cssH + 4) {
    paintNowLine(frame.ctx, { cssW: frame.cssW, nowY, color: frame.c.now, heads: nowHeads });
  }
}

function paintHomeCharges(frame: PaintFrame) {
  paintCharges({
    ctx: frame.ctx,
    candidates: chargeCandidates(),
    liveSpan: liveSpanAbs,
    spineX: (ao, startAbs) => chargeSpine.get(ao.id) ?? shell.displayedX(ao.id)?.startX ?? laneSpineX(shell.packedLane(ao.id, startAbs)),
    railOf: (id) => chargeRail.get(id),
    wrapOf: (id) => doingWraps.get(id),
    yView: frame.yView,
    nowAbs: frameNowAbs,
    nowMs: performance.now(),
    colourFallback: frame.c.accent,
    metrics: DOING_METRICS,
  });
  pruneDoingCharge({ has: id => id === focused.value });
  for (const paint of pendingSelections) paint(frame.ctx);
}

const homeHooks: ShellHooks<ActivityObject> = {
  hoveredRow: () => review.hovered.value,
  beginFrame: () => {
    doingWraps = new Map();
    nowHeads = [];
    pendingSelections = [];
    chargeSpine = new Map();
    chargeRail = new Map();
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
  createMethod,
  precisionBusy,
  selectedId: () => selectedId.value,
  storedSpan: (id) => {
    const ao = activityIndex.value.byId.get(id); // read every frame by the motion core: a lookup, not a scan
    if (!ao) return null;
    const { startAbs, endAbs } = storedSpanAbs(ao);
    return { startAbs, endAbs, keepDoing: isDoingEnd(ao.end_at), inPlan: linkOf(ao.id) != null, startCol: ao.start_col, endCol: ao.end_col, startSlot: ao.start_slot, endSlot: ao.end_slot, turnMin: ao.turn_min };
  },
  persistCreate: async (startAbs, endAbs, aim) => {
    const created = await create({ ...encodeAbsSpan(startAbs, endAbs), start_col: aim.startCol, start_slot: aim.startSlot, end_col: aim.endCol, end_slot: aim.endSlot });
    return { id: created.id };
  },
  persistColumns: writes.persistColumns,
  persistGroup: writes.persistGroup,
  persistSettle: async (settled) => {
    const instanceId = linkOf(settled.id);
    if (instanceId != null) {
      // A plan moves as a whole, by the delta `planDragCommit` snapped; a member's own columns join
      // the same session, so both save in one batch (V3.4 T68; was MF-73).
      holdShift(instanceId, Math.round(settled.commitStartAbs - settled.originStartAbs) * 60_000, settled.id);
      const own = stationFields(settled); // a station's columns and bend (its time is the plan's, T65 Q26)
      if (Object.keys(own).length > 0) hold(settled.id, own, settled.menuVerb ? { verb: settled.menuVerb } : null);
      return;
    }
    await writes.persistSettle(settled);
  },
  // A plan member moves the whole plan: snapped delta, no soft join; its stations move only sideways (T65 Q26).
  commitSnap: (m, step) => (linkOf(m.id) == null ? null : planDragCommit(m, step)),
  onSelect: (id) => {
    void select(id);
  },
  onEmptyDown: () => {
    void dismiss();
  },
  // The station menus (V3.4 T65): Now, and play / pause where Doing may start or runs (Q15, Q16).
  nowAbs: () => absoluteMinutes(originDate.value, todayLocal(), minutesOfDay()),
  canPlay: (id) => {
    const ao = activityIndex.value.byId.get(id);
    return !!ao && canStartDoing(ao, { inPlan: linkOf(id) != null });
  },
  focusAction,
  onFocus: id => {
    const row = activityIndex.value.byId.get(id);
    choice.value = row && focusAction(id) === "focus" ? { activity: row.uuid, plan: planOf(id)?.uuid } : undefined;
  },
  onDoing: (id, action) => {
    if (action === "play") {
      startDoing(id, { inPlan: linkOf(id) != null }).catch((e) => showSaveError(e, "Start Doing failed"));
    } else {
      stopDoing(id).catch((e) => showSaveError(e, "Stop Doing failed"));
    }
  },
  // The dotted Lines over empty time (V3.4 T80): a click makes the Line between the two stations, at their own saved times; up to now, at this minute.
  gaps: {
    limitMin: () => gapHours.value * 60,
    savedTimes: (id) => {
      const ao = activityIndex.value.byId.get(id);
      return ao ? { startAt: ao.start_at, endAt: ao.end_at } : null;
    },
    create: ({ from, to }) => {
      // At high zoom a gap can fit within a minute. Keep seconds if rounding would reverse it or make a Dot.
      const minute = Math.floor(to.abs);
      const end_at = to.at ?? (minute - from.abs < 1 / 60 ? new Date().toISOString() : encodeAbsSpan(from.abs, minute).end_at);
      return create({ start_at: from.at, end_at, start_col: from.col, start_slot: from.slot, end_col: to.col, end_slot: to.slot }, { joined: true });
    },
  },
  keepDrawing: () => chargeLive(chargeCandidates()),
  hooks: homeHooks,
});

// The minutes count from a new midnight: the motion core starts again (T62 A13).
watch(originDate, () => shell.forgetRows());
// Shallow: the store replaces the array on every change; rows on screen ease to what changed.
watch(activities, () => shell.syncRows());
watch([focused, choice, plans, () => timer.value?.manual, () => selectedId.value != null && focusAction(selectedId.value)], () => shell.invalidate());
watch([review.hovered, review.filter, () => newName.value?.topic], () => shell.invalidate());
watch(() => shell.hoverHit.value?.id, id => { review.hovered.value = id ?? null; });
review.gaps.value = { forDay: shell.listGaps, fill: shell.fillGap };

// Enter / leave, the undo reveal, the Sort and Curve runner and the menus' delete (V3.4 T71: one host).
const { onMenuDelete } = useCanvasHost(shell, {
  historyKey: HOME_HISTORY,
  table: "activity",
  revealChanged,
  selectedId: () => selectedId.value,
  deleteRow: (id, choice: DeleteChoice) => deleteActivity(id, choice),
  start: async () => {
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
  },
  stop: () => {
    clearCanvasAtNow();
    stopNowTicks();
  },
});

/**
 * After an undo, redo or jump: when none of the changed activities shows, the camera moves to the
 * first one still there (V3.4 T63 Q20).
 */
function revealChanged(ids: number[]) {
  const rows = ids.flatMap((id) => activityIndex.value.byId.get(id) ?? []);
  if (rows.length === 0) return;
  const dayH = dayHeightPx(zoomPercent.value, Math.max(1, viewportHeight.value));
  const top = scrollTop.value;
  const bottom = top + viewportHeight.value;
  const shows = rows.some((ao) => {
    const { startAbs, endAbs } = storedSpanAbs(ao);
    return (endAbs / MINUTES_PER_DAY) * dayH >= top && (startAbs / MINUTES_PER_DAY) * dayH <= bottom;
  });
  if (shows) return;
  const { date, minutes } = utcIsoToLocalParts(rows[0].start_at);
  viewport.animateJumpToDate(date, minutes);
}

/** The selected activity, for its station menus' colour and name. */
const selectedRow = computed(() => (selectedId.value == null ? undefined : activityIndex.value.byId.get(selectedId.value)));
const selectedInPlan = computed(() => selectedId.value != null && linkOf(selectedId.value) != null);
</script>

<template>
  <CanvasViewport ref="host" :content-height="contentHeight" @keydown="shell.onStationKey">
    <StationOverlay
      :shell="shell"
      :colour="selectedRow?.colour ?? ''"
      :topic="selectedRow?.topic || 'untitled'"
      delete-label="Delete activity"
      :in-plan="selectedInPlan"
      @delete="onMenuDelete"
    />
    <NowCluster
      :face="timer?.face ?? null"
      :waiting="timer?.id === null"
      :viewport-y="nowViewportY"
      :visible="clockVisible"
      :busy="markBusy"
      @mark="createMarkAtOffset"
      @doing="createDoingNow"
    />
  </CanvasViewport>
</template>
