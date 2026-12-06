<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import CanvasViewport from "./CanvasViewport.vue";
import NowCluster from "./NowCluster.vue";
import StationOverlay from "./StationOverlay.vue";
import { useActivities } from "../../composables/useActivities";
import { useCanvasShell, type DropCommit, type SelectedStation, type ShellHooks } from "../../composables/useCanvasShell";
import { useCreateMethod } from "../../composables/useCreateMethod";
import { useNowCluster } from "../../composables/useNowCluster";
import { usePlans } from "../../composables/usePlans";
import { deleteActivity, type DeleteChoice } from "../../composables/deleteActivity";
import { showDeleteFailed } from "../../composables/deleteToast";
import { HOME_HISTORY } from "../../composables/canvasHistory";
import { registerStyles } from "../../composables/canvasStyles";
import { onRowPresence } from "../../composables/rowPresence";
import { useCanvasHistory } from "../../composables/useCanvasHistory";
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
import { xAtY, type Pt } from "../../lib/timeline/linePath";
import { laneSpineX } from "../../lib/timeline/canvasKit/laneGeometry";
import { paintNowLine } from "../../lib/timeline/nowCluster";
import { JUNCTION_EPS } from "../../lib/timeline/junctionLayout";
import {
  absoluteMinutes,
  encodeChronologicalSpan,
  fromAbsoluteMinutes,
} from "../../lib/timeline/aoInterval";
import { DOING_END, canStartDoing, isDoingEnd } from "../../lib/timeline/doing";
import { chargingIds, pruneDoingCharge } from "../../lib/timeline/doingPaint/charge";
import { paintDoingChrome } from "../../lib/timeline/doingPaint/chrome";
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
  todayLocal,
  yWithinDay,
} from "../../lib/timeline/timeMath";
import type { ActivityObject } from "../../lib/models/types";
import type { StepHint } from "../../lib/history/step";
import { heldPatches, junctionHint, stationFields, type StationSpan } from "../../lib/timeline/stationMoves";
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
  hold,
  holdMany,
  startDoing,
  stopDoing,
  showSaveError,
} = useActivities();
const { linkOf, holdShift } = usePlans();

const { createMethod, precisionBusy } = useCreateMethod();

const route = useRoute();
/**
 * A canvas created under `?ao=` is the one Home is about to replace (clearing the query
 * remounts Home), so it never takes the follow; decided now, not after an await (QA-N2).
 */
const createdForDeepLink = route.query.ao != null;
const host = ref<InstanceType<typeof CanvasViewport> | null>(null);
const scrollEl = computed(() => host.value?.scrollEl ?? null);
const canvasEl = computed(() => host.value?.canvasEl ?? null);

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

/**
 * A settled move or resize, with the columns of a sideways drop, held in the activity's position
 * session (V3.4 T62; T68): saved once when the user stops moving it.
 */
function holdSpan(settled: DropCommit, hint: StepHint | null) {
  hold(settled.id, { ...spanFields(settled.id, settled.commitStartAbs, settled.commitEndAbs), ...stationFields(settled) }, hint);
}

/** A span as an activity's fields: a Doing's open end stays open. */
function spanFields(id: number, startAbs: number, endAbs: number) {
  const encoded = encodeAbsSpan(startAbs, endAbs);
  const live = activities.value.find((a) => a.id === id);
  return { start_at: encoded.start_at, end_at: live && isDoingEnd(live.end_at) ? DOING_END : encoded.end_at };
}

/** A junction moved as a whole (V3.4 T65 junction mode; CP-31), or a Sort or Curve (T66, T67; CP-35): every row in one held step. */
function holdJunction(moves: { id: number; after: StationSpan }[], owner: SelectedStation, hint?: StepHint) {
  holdMany(heldPatches(moves, (id, s) => spanFields(id, s.startAbs, s.endAbs)), owner.id, hint ?? junctionHint(owner));
}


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
/** Spines of the Doing heads on the now line this frame (Doings and running plans): the line breaks there (T51 Q9). */
let nowHeads: number[] = [];
/** Selection marks of Doings and running plans, drawn after the pulse and trucks (T51 F2). */
let pendingSelections: ((ctx: CanvasRenderingContext2D) => void)[] = [];
const deferSelection = (paint: (ctx: CanvasRenderingContext2D) => void) => {
  pendingSelections.push(paint);
};
/** The break: 4px clear of the head where the line crosses its middle, half as wide as its tails (T51 Q10). */
const NOW_GAP_HALF = DOING_HEAD_R / 2 + 4;
/** Start-day spine from this frame. A charge must not aim the spring elsewhere. */
let chargeSpine = new Map<number, number>();
/** A turned Line's path from this frame, for its charge (V3.4 T62). */
let chargeRail = new Map<number, Pt[]>();

/** Where an entry is at `y`: on its path when turned, else on its spine. */
const xOnEntry = (geom: EntryGeom, y: number) => (geom.rail ? xAtY(geom.rail, y) : geom.spine);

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
      shadowColour: frame.c.shadow,
      metrics: DOING_METRICS,
      deferSelection,
    });
}

function paintEntryChrome(frame: PaintFrame, en: CanvasEntry<ActivityObject>, geom: EntryGeom) {
  if (!en.seg.openTop) chargeSpine.set(en.id, geom.spine);
  if (geom.rail) chargeRail.set(en.id, geom.rail);
  const discAtStart = !geom.omitStart && !en.seg.openTop;
  const discAtEnd = !geom.omitEnd && !en.seg.openBottom;
  if (isDoingEnd(en.row.end_at)) {
    addWrap(en.id, { wrapStart: discAtStart, wrapEnd: discAtEnd });
    if (discAtEnd) nowHeads.push(xOnEntry(geom, geom.drawY1));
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
      selectAccent: frame.c.select,
      shadowColour: frame.c.shadow,
      metrics: DOING_METRICS,
      deferSelection,
    });
    if (wrap) addWrap(en.id, wrap);
    if (wrap?.wrapEnd) nowHeads.push(xOnEntry(geom, frame.yView(frameNowAbs)));
  }
}

function paintNowLineIn(frame: PaintFrame, band: LaneBand<ActivityObject>) {
  const day = band.days[0];
  if (!day || addDays(originDate.value, day.index) !== frameToday) return;
  const nowY = day.top + yWithinDay(minutesOfDay(), frame.zoom, frame.vh);
  if (nowY >= -4 && nowY <= frame.cssH + 4) {
    paintNowLine(frame.ctx, { cssW: frame.cssW, nowY, color: frame.c.now, heads: nowHeads, halfGap: NOW_GAP_HALF });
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
  pruneDoingCharge(activityIndex.value.byId); // charges of deleted activities go
  for (const paint of pendingSelections) paint(frame.ctx);
}

const homeHooks: ShellHooks<ActivityObject> = {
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
    return { startAbs, endAbs, uuid: ao.uuid, keepDoing: isDoingEnd(ao.end_at), startCol: ao.start_col, endCol: ao.end_col, startSlot: ao.start_slot, endSlot: ao.end_slot, turnMin: ao.turn_min };
  },
  persistCreate: async (startAbs, endAbs, place) => {
    const created = await create({ ...encodeAbsSpan(startAbs, endAbs), start_col: place.col, start_slot: place.slot });
    return { id: created.id };
  },
  persistColumns: async (id, columns) => {
    hold(id, stationFields({ columns }));
  },
  persistGroup: holdJunction,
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
    if (settled.menuVerb) {
      holdSpan(settled, { verb: settled.menuVerb });
      return;
    }
    const partner = settled.joinedTo == null ? undefined : activities.value.find((a) => a.id === settled.joinedTo);
    holdSpan(settled, partner ? { verb: "join", partner } : null);
  },
  // A plan member moves the whole plan: snapped delta, no soft join; its stations move only sideways (T65 Q26).
  commitSnap: (m, step) => (linkOf(m.id) == null ? null : planDragCommit(m, step)),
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
  // The station menus (V3.4 T65): Now, and play / pause where Doing may start or runs (Q15, Q16).
  nowAbs: () => absoluteMinutes(originDate.value, todayLocal(), minutesOfDay()),
  canPlay: (id) => {
    const ao = activityIndex.value.byId.get(id);
    return !!ao && canStartDoing(ao, { inPlan: linkOf(id) != null });
  },
  onDoing: (id, action) => {
    if (action === "play") {
      startDoing(id, { inPlan: linkOf(id) != null }).catch((e) => showSaveError(e, "Start Doing failed"));
    } else {
      stopDoing(id).catch((e) => showSaveError(e, "Stop Doing failed"));
    }
  },
  blockEndDrag: (id) => {
    const ao = activities.value.find((a) => a.id === id);
    return !!(ao && isDoingEnd(ao.end_at));
  },
  lockStationTime: (id) => linkOf(id) != null,
  keepDrawing: () => chargeLive(chargeCandidates()),
  hooks: homeHooks,
});

// The minutes count from a new midnight: the motion core starts again (T62 A13).
watch(originDate, () => shell.forgetRows());
// Shallow: the store replaces the array on every change; rows on screen ease to what changed.
watch(activities, () => shell.syncRows());

let unregisterStyles: (() => void) | null = null;
// Activities entering and leaving (V3.4 T70 Q14): a delete, an Insert plan, an undo or redo of either.
const stopPresence = onRowPresence(HOME_HISTORY, shell.rowsPresence);

onMounted(async () => {
  shell.attach();
  unregisterStyles = registerStyles(HOME_HISTORY, {
    run: (id) => void shell.runStyle(id),
    preview: shell.setPreview,
    previewed: () => shell.stylePreview.value?.id ?? null,
  });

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

/** The station menus' delete (V3.4 T70 Q3, Q13): the editor's action; a failure as a toast. */
function onMenuDelete(choice: DeleteChoice) {
  const id = selectedId.value;
  if (id != null) deleteActivity(id, choice).catch(showDeleteFailed);
}

const stopHistoryReveal = useCanvasHistory().onApplied((key, ids) => {
  if (key === HOME_HISTORY) revealChanged(ids.activity);
});

onUnmounted(() => {
  unregisterStyles?.();
  stopPresence();
  clearCanvasAtNow();
  stopNowTicks();
  stopHistoryReveal();
});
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
      :viewport-y="nowViewportY"
      :visible="clockVisible"
      :busy="markBusy"
      @mark="createMarkAtOffset"
      @doing="createDoingNow"
    />
  </CanvasViewport>
</template>
