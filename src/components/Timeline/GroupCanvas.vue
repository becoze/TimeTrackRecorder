<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { useCanvasGestures } from "../../composables/useCanvasGestures";
import { useCanvasMotion, type YSettleState } from "../../composables/useCanvasMotion";
import { useGroupCreateMethod } from "../../composables/useGroupCreateMethod";
import { useGroupSandboxCamera } from "../../composables/useGroupSandboxCamera";
import {
  AXIS_WIDTH,
  BLOCK_INSET,
  DOT_RADIUS,
  LANE0_GUTTER,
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
import {
  JOIN_TOLERANCE_MINUTES,
  junctionOmitFlags,
  layoutJunctions,
} from "../../lib/timeline/junctionLayout";
import { maxLabelWidth, type LabelObstacle } from "../../lib/timeline/labelLayout";
import { assignLanes } from "../../lib/timeline/laneLayout";
import {
  createScrollCoast,
  wheelDeltaPixels,
} from "../../lib/timeline/inertialCoast";
import { prefersReducedMotion } from "../../lib/timeline/spring";
import {
  dayHeightPx,
  hourHeightPx,
  hourLabelStep,
  MINUTES_PER_DAY,
  showHalfHourTicks,
} from "../../lib/timeline/timeMath";
import {
  formatRelHourLabel,
  formatRelStamp,
} from "../../lib/timeline/relAxis";
import {
  GROUP_MAX_ABS_MIN,
  GROUP_SPAN_DAYS,
} from "../../lib/timeline/groupSpan";
import {
  railLoadIn,
  railSlotLoadIn,
  railSlotLoadInDurationMs,
} from "../../lib/motion/railLoadIn";
import { registerCreateAbort } from "../../lib/desktop/homeBack";
import {
  createMember,
  updateMember,
} from "../../lib/db/groups";
import type { GroupTemplateMember } from "../../lib/models/types";

const LANE_PREF_STORAGE_KEY = "ttr.v31.groupLanePrefs";

const props = defineProps<{
  groupId: number;
  members: GroupTemplateMember[];
  selectedId: number | null;
  reload: () => Promise<void>;
}>();

const emit = defineEmits<{
  select: [id: number];
  empty: [];
}>();

const { createMethod, precisionBusy, load: loadCreateMethod } =
  useGroupCreateMethod();

const scrollEl = ref<HTMLElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);
const lanePrefsByUuid = new Map<string, number>();
const lanePrefsById = new Map<number, number>();

const {
  zoomPercent,
  viewportHeight,
  contentHeight,
  spacerPx,
  dayPickActive,
  axisChromeVisible,
  scrollRequestId,
  yAtAbs: camYAtAbs,
  absAtY: camAbsAtY,
  setViewportHeight,
  setScrollTop,
  takePendingScroll,
  nudgeZoom,
  syncFocusedDayFromScroll,
  resetSession,
  jumpToDay,
} = useGroupSandboxCamera();

let rafId = 0;
let needsDraw = true;
let resizeObserver: ResizeObserver | null = null;
let axisLoadInRoster: Map<string, number> | null = null;
let axisLoadInActive = false;
let axisLoadInStartMs = 0;
let axisLoadInUntilMs = 0;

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
    ghost: readCssVar("--timeline-ghost", "#c5cad3"),
    axisBg: readCssVar("--timeline-axis-bg", "#f0f2f5"),
    preview: readCssVar("--timeline-preview", "#2b6cb0"),
  };
}

function invalidate() {
  needsDraw = true;
}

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
  const spacer = spacerPx.value;

  const firstDay = Math.max(0, Math.floor((top - spacer) / dayH) - 2);
  const lastDay = Math.min(
    Math.ceil((top + cssH - spacer) / dayH) + 2,
    GROUP_SPAN_DAYS,
  );

  const entries: { key: string; y: number }[] = [];
  for (let di = firstDay; di < lastDay; di++) {
    if (di < 0) continue;
    const dayTop = spacer + di * dayH - top;
    for (let hour = 0; hour < 24; hour++) {
      if (hour % step !== 0) continue;
      const y = dayTop + hour * hourH;
      if (y < -64 || y > cssH + 64) continue;
      entries.push({ key: `${di}|${hour}`, y });
    }
  }
  entries.sort((a, b) => a.y - b.y || a.key.localeCompare(b.key));
  entries.forEach((e, i) => map.set(e.key, i));
  return map;
}

function axisLabelLoadInForKey(key: string): { opacity: number; dy: number } {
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
  axisLoadInUntilMs = axisLoadInStartMs + railSlotLoadInDurationMs(roster.size);
  axisLoadInActive = true;
  invalidate();
}

function applyPendingScroll() {
  const pending = takePendingScroll();
  const el = scrollEl.value;
  if (pending == null || !el) return;
  el.scrollTop = pending;
  setScrollTop(el.scrollTop);
  syncFocusedDayFromScroll();
  invalidate();
}

function yAtAbs(abs: number): number {
  return camYAtAbs(abs);
}

function absAtY(contentY: number): number {
  return camAbsAtY(contentY);
}

function maxAbsMinutes(): number {
  return GROUP_MAX_ABS_MIN;
}

function clampAbs(minutes: number): number {
  return Math.min(GROUP_MAX_ABS_MIN, Math.max(0, minutes));
}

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
    absAtY,
    snap: snapAbsMinutes,
    clamp: clampAbs,
    maxAbs: maxAbsMinutes,
  },
  createMethod,
  precisionBusy,
  getScrollEl: () => scrollEl.value,
  hitTest: (x, y) => hitTestTarget(x, y),
  getSpan: (id) => {
    const row = props.members.find((m) => m.id === id);
    if (!row) return null;
    const startAbs = row.offset_min;
    const endAbs = row.offset_min + row.duration_min;
    const layout = assignLanes(laneInputs()).find((l) => l.id === id);
    const originLane = lanePrefsById.get(id) ?? layout?.lane ?? 0;
    return { startAbs, endAbs, originLane, keepDoing: false };
  },
  persist: async (startAbs, endAbs, reason) => {
    if (reason !== "create") return;
    const start = clampAbs(Math.max(0, Math.min(startAbs, endAbs)));
    const end = clampAbs(Math.max(startAbs, endAbs));
    const row = await createMember(props.groupId, {
      offset_min: start,
      duration_min: Math.max(0, end - start),
    });
    await props.reload();
    return { id: row.id };
  },
  onInvalidate: () => invalidate(),
  onSelect: (id) => emit("select", id),
  onEmptyDown: () => emit("empty"),
  rejectCreateAt: (contentY) =>
    contentY < spacerPx.value - 0.5 ||
    contentY > yAtAbs(GROUP_MAX_ABS_MIN) + 0.5,
  onCreated: (id, fromSpineX) => {
    emit("select", id);
    const layout = assignLanes(laneInputs()).find((l) => l.id === id);
    if (!layout) return;
    motion.beginSettleToLane(id, fromSpineX, layout.lane);
  },
  onCommitManip: (m) => commitManip(m),
  onBeginManip: (id) => motion.abandonYSettleIfOther(id),
  onManipPreview: () => motion.ensureMotionLoop(),
  onCancel: () => motion.clearYSettle(),
  setHoverCursor: (zone) => setHoverCursor(zone),
  onEdgeScroll: () => invalidate(),
});

const motion = useCanvasMotion({
  onInvalidate: () => invalidate(),
  persistYSettle: (settled) => persistYSettle(settled),
  getManipId: () => manip.value?.id ?? null,
  getManipPreviewSpineX: () => manip.value?.previewSpineX ?? null,
});

function liveSpan(row: GroupTemplateMember): { start: number; end: number } {
  const m = manip.value;
  if (m && m.id === row.id) {
    return {
      start: Math.min(m.previewStartAbs, m.previewEndAbs),
      end: Math.max(m.previewStartAbs, m.previewEndAbs),
    };
  }
  const y = motion.getYSettle();
  if (y && y.id === row.id) {
    return {
      start: Math.min(y.startSpring.value, y.endSpring.value),
      end: Math.max(y.startSpring.value, y.endSpring.value),
    };
  }
  return {
    start: row.offset_min,
    end: row.offset_min + row.duration_min,
  };
}

function laneInputs() {
  return props.members.map((row) => {
    const span = liveSpan(row);
    return {
      id: row.id,
      startMinutes: span.start,
      endMinutes: span.end,
      preferredLane:
        manip.value?.id === row.id
          ? manip.value.previewLane
          : lanePrefsById.get(row.id),
    };
  });
}

function loadLanePrefsFromStorage() {
  lanePrefsByUuid.clear();
  for (const [uuid, lane] of loadLanePrefs(LANE_PREF_STORAGE_KEY)) {
    lanePrefsByUuid.set(uuid, lane);
  }
}

function saveLanePrefsToStorage() {
  saveLanePrefs(LANE_PREF_STORAGE_KEY, lanePrefsByUuid);
}

function syncLanePrefsFromMembers() {
  const next = syncLanePrefsById(lanePrefsByUuid, props.members);
  lanePrefsById.clear();
  for (const [id, lane] of next) lanePrefsById.set(id, lane);
}

function setLanePref(id: number, lane: number) {
  const row = props.members.find((m) => m.id === id);
  if (!row) return;
  const L = Math.max(0, Math.floor(lane));
  lanePrefsById.set(id, L);
  lanePrefsByUuid.set(row.uuid, L);
  saveLanePrefsToStorage();
}

async function persistSpan(id: number, startAbs: number, endAbs: number) {
  const start = clampAbs(Math.min(startAbs, endAbs));
  const end = clampAbs(Math.max(startAbs, endAbs));
  await updateMember(id, {
    offset_min: start,
    duration_min: Math.max(0, end - start),
  });
  await props.reload();
}

async function persistYSettle(settled: YSettleState) {
  if (
    settled.commitStartAbs === settled.originStartAbs &&
    settled.commitEndAbs === settled.originEndAbs
  ) {
    return;
  }
  try {
    await persistSpan(
      settled.id,
      settled.commitStartAbs,
      settled.commitEndAbs,
    );
  } catch (err) {
    console.error("Group manip save failed", err);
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

function hitTestTarget(contentX: number, contentY: number): HitResult | null {
  if (contentX < AXIS_WIDTH) return null;
  if (contentY < spacerPx.value - 0.5) return null;
  if (contentY > yAtAbs(GROUP_MAX_ABS_MIN) + 0.5) return null;
  const lanes = assignLanes(laneInputs());
  const laneMap = new Map(lanes.map((l) => [Number(l.id), l]));
  const spans: HitSpan[] = [];
  for (const row of props.members) {
    const layout = laneMap.get(row.id);
    if (!layout) continue;
    const span = liveSpan(row);
    const isDot = span.end - span.start < 0.01;
    const spineX = motion.spineXForId(row.id, layout.lane);
    const y0 = yAtAbs(span.start);
    const y1 = yAtAbs(span.end);
    spans.push({
      id: row.id,
      isDot,
      spineX,
      y0,
      y1,
      bodyTop: y0,
      bodyBot: y1,
      topic: row.topic || "untitled",
      endHitR: DOT_RADIUS + 6,
      startMinutes: span.start,
      endMinutes: span.end,
    });
  }
  return hitTestSpans(contentX, contentY, spans, {
    showExpand: (id) =>
      hoverHit.value?.id === id ||
      props.selectedId === id ||
      manip.value?.id === id,
  });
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

  if (
    laneMoved &&
    previewSpineX != null &&
    (mode === "move" || mode === "dot")
  ) {
    const dragged = props.members.find((row) => row.id === id);
    const draggedSpan = dragged ? liveSpan(dragged) : { start: 0, end: 0 };
    const otherEntries = props.members.filter((row) => row.id !== id);
    const othersPack = assignLanes(
      laneInputs().filter((input) => input.id !== id),
    );
    const others = otherEntries.map((row) => {
      const span = liveSpan(row);
      return {
        id: row.id,
        start: span.start,
        end: span.end,
        lane: othersPack.find((l) => l.id === row.id)?.lane ?? 0,
      };
    });
    const snapLane = resolveLaneSnap(
      previewSpineX,
      { id, start: draggedSpan.start, end: draggedSpan.end },
      others,
    );
    const snapshot = assignLanes(
      laneInputs().map((input) =>
        input.id === id ? { ...input, preferredLane: originLane } : input,
      ),
    );
    const packedLaneOf = new Map<number, number>();
    for (const l of snapshot) packedLaneOf.set(Number(l.id), l.lane);
    applyOverlapLaneSwap({
      draggedId: id,
      newLane: snapLane,
      previousLane: originLane,
      spans: props.members.map((row) => {
        const span = liveSpan(row);
        return { id: row.id, start: span.start, end: span.end };
      }),
      prefOf: (mid) => lanePrefsById.get(mid),
      packedLaneOf,
      setPref: setLanePref,
    });
    motion.beginSettleToLane(id, previewSpineX, snapLane);
  }

  const joinLanes = assignLanes(laneInputs());
  const joinSpans = props.members.map((row) => {
    const span = liveSpan(row);
    return {
      id: row.id,
      start: span.start,
      end: span.end,
      colour: row.colour || "#888",
      lane: joinLanes.find((l) => l.id === row.id)?.lane ?? 0,
    };
  });
  const { startAbs, endAbs } = applySoftJoinSnap(m, 0, joinSpans);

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
  const axisLabelStep = showAxisText ? hourLabelStep(hourH) : 6;
  const halfTicks = dayPick ? false : showHalfHourTicks(hourH);
  const top = host.scrollTop;
  const spacer = spacerPx.value;
  const c = colors();
  const yView = (abs: number) => yAtAbs(abs) - top;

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

  const spacerView = spacer - top;
  if (spacerView > 0) {
    ctx.fillStyle = c.bg;
    ctx.fillRect(AXIS_WIDTH, 0, cssW - AXIS_WIDTH, spacerView);
  }
  const workspaceBottom = spacer + GROUP_SPAN_DAYS * dayH - top;
  if (workspaceBottom < cssH) {
    ctx.fillStyle = c.bg;
    ctx.fillRect(
      AXIS_WIDTH,
      Math.max(0, workspaceBottom),
      cssW - AXIS_WIDTH,
      cssH - Math.max(0, workspaceBottom),
    );
  }

  const firstDay = Math.max(0, Math.floor((top - spacer) / dayH) - 1);
  const lastDay = Math.min(
    Math.ceil((top + cssH - spacer) / dayH) + 1,
    GROUP_SPAN_DAYS,
  );

  for (let dayIndex = firstDay; dayIndex < lastDay; dayIndex++) {
    if (dayIndex < 0) continue;
    const dayTop = spacer + dayIndex * dayH - top;
    ctx.fillStyle = c.surface;
    ctx.fillRect(AXIS_WIDTH, dayTop, cssW - AXIS_WIDTH, dayH);

    ctx.save();
    ctx.font = '12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";

    for (let hour = 0; hour <= 24; hour++) {
      const y = dayTop + hour * hourH;
      if (y < -24 || y > cssH + 24) continue;
      const abs = dayIndex * MINUTES_PER_DAY + hour * 60;
      const isMajor = hour % 6 === 0;
      const showLabel = showAxisText && hour < 24 && hour % axisLabelStep === 0;
      if (showLabel) {
        const li = axisLabelLoadInForKey(`${dayIndex}|${hour}`);
        if (li.opacity > 0.01) {
          ctx.save();
          ctx.globalAlpha = li.opacity;
          ctx.fillStyle = isMajor ? c.text : c.muted;
          ctx.font = isMajor
            ? '600 12px "Segoe UI", system-ui, sans-serif'
            : '12px "Segoe UI", system-ui, sans-serif';
          ctx.fillText(formatRelHourLabel(abs), AXIS_WIDTH - 10, y + li.dy);
          ctx.restore();
        }
      }

      const isCap = hour === 24 && dayIndex === GROUP_SPAN_DAYS - 1;
      ctx.beginPath();
      ctx.strokeStyle = hour === 0 || hour === 24 ? c.border : c.ghost;
      ctx.globalAlpha = hour === 0 || hour === 24 ? 0.88 : isMajor ? 0.55 : 0.28;
      ctx.lineWidth = isCap ? 2.75 : hour === 0 || hour === 24 ? 1.75 : 1;
      ctx.setLineDash(hour === 0 || hour === 24 ? [] : [2, 6]);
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

    ctx.strokeStyle = c.border;
    ctx.lineWidth = dayIndex === GROUP_SPAN_DAYS - 1 ? 2.75 : 1.75;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.moveTo(0, dayTop + dayH);
    ctx.lineTo(cssW, dayTop + dayH);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  const lanes = assignLanes(laneInputs());
  const laneMap = new Map(lanes.map((l) => [Number(l.id), l]));
  const junctionSpans = props.members.map((row) => {
    const span = liveSpan(row);
    return {
      id: row.id,
      start: span.start,
      end: span.end,
      colour: row.colour || c.accent,
      lane: laneMap.get(row.id)?.lane ?? 0,
    };
  });
  const junctionLayout = layoutJunctions(
    junctionSpans,
    (lane) => laneSpineX(lane),
    softJoinContextFromManip(manip.value),
  );
  for (const node of junctionLayout.nodes) {
    node.cx = motion.spineXForId(node.ownerId, node.lane);
  }
  for (const bridge of junctionLayout.bridges) {
    const xA = junctionLayout.nodes.find(
      (n) =>
        Math.abs(n.minutes - bridge.minutes) < 0.01 && n.lane === bridge.lane0,
    )?.cx;
    const xB = junctionLayout.nodes.find(
      (n) =>
        Math.abs(n.minutes - bridge.minutes) < 0.01 && n.lane === bridge.lane1,
    )?.cx;
    if (xA != null && xB != null) {
      bridge.x0 = Math.min(xA, xB);
      bridge.x1 = Math.max(xA, xB);
    } else {
      bridge.x0 = laneSpineX(bridge.lane0);
      bridge.x1 = laneSpineX(bridge.lane1);
    }
  }

  const labelObstacles: LabelObstacle[] = props.members.map((row) => {
    const layout = laneMap.get(row.id)!;
    const span = liveSpan(row);
    const y0 = yView(span.start);
    const y1 = yView(span.end);
    return {
      id: row.id,
      x: motion.spineXForId(row.id, layout.lane),
      y0: Math.min(y0, y1) - DOT_RADIUS,
      y1: Math.max(y0, y1) + DOT_RADIUS,
    };
  });

  for (const b of junctionLayout.bridges) {
    paintJunctionBridge(ctx, b.x0, b.x1, yView(b.minutes), b.colour0, b.colour1);
  }

  for (const row of props.members) {
    const layout = laneMap.get(row.id);
    if (!layout) continue;
    const span = liveSpan(row);
    const isDot = span.end - span.start < 0.01;
    const spine = motion.spineXForId(row.id, layout.lane);
    const x = spine - SPINE_X;
    const y0 = yView(span.start);
    const y1 = yView(span.end);
    const showHandles =
      hoverHit.value?.id === row.id ||
      props.selectedId === row.id ||
      manip.value?.id === row.id;
    const omit = junctionOmitFlags(
      row.id,
      span.start,
      span.end,
      junctionLayout.nodes,
      spine,
    );
    let drawY0 = y0;
    let drawY1 = y1;
    if (omit.omitStart || omit.omitEnd) {
      for (const n of junctionLayout.nodes) {
        if (!n.localIds.has(row.id)) continue;
        if (
          omit.omitStart &&
          Math.abs(n.minutes - span.start) <= JOIN_TOLERANCE_MINUTES + 1
        ) {
          drawY0 = yView(n.minutes);
        }
        if (
          omit.omitEnd &&
          Math.abs(n.minutes - span.end) <= JOIN_TOLERANCE_MINUTES + 1
        ) {
          drawY1 = yView(n.minutes);
        }
      }
    }
    const labelX = spine + DOT_RADIUS + 8;
    const bandY0 = isDot ? drawY0 - 14 : Math.min(drawY0, drawY1) - 2;
    const bandY1 = isDot ? drawY0 + 14 : Math.min(drawY0, drawY1) + 40;
    const labelMaxW = maxLabelWidth({
      labelX,
      bandY0,
      bandY1,
      canvasRight: cssW,
      obstacles: labelObstacles,
      selfId: row.id,
    });
    paintAoBlock(ctx, {
      x,
      y0: drawY0,
      y1: drawY1,
      isDot,
      fill: row.colour || c.accent,
      topic: row.topic,
      startLabel: formatRelStamp(span.start),
      endLabel: formatRelStamp(span.end),
      selected: props.selectedId === row.id,
      omitStartDisc: omit.omitStart,
      omitEndDisc: omit.omitEnd,
      labelMaxW,
      c: { accent: c.accent, text: c.text, muted: c.muted },
    });
    if (showHandles) {
      paintHandles(ctx, {
        x,
        y0: drawY0,
        isDot,
        fill: row.colour || c.accent,
      });
    }
  }

  for (const node of junctionLayout.nodes) {
    paintJunctionNode(
      ctx,
      node.cx,
      yView(node.minutes),
      node,
      motion.joinScaleForNode(node),
    );
  }

  if (preview.value) {
    const spineX = clampGhostSpineX(preview.value.spineX, cssW);
    const x = spineX - SPINE_X;
    const a = Math.min(preview.value.startAbs, preview.value.endAbs);
    const b = Math.max(preview.value.startAbs, preview.value.endAbs);
    const y0 = yView(a);
    const y1 = yView(b);
    const isDot = b - a < 0.01;
    paintAoBlock(ctx, {
      x,
      y0,
      y1: isDot ? y0 : y1,
      isDot,
      fill: c.preview,
      topic: "untitled",
      startLabel: formatRelStamp(a),
      endLabel: formatRelStamp(b),
      selected: false,
      ghost: true,
      labelMaxW: 120,
      c: { accent: c.accent, text: c.text, muted: c.muted },
    });
    const snapA = snapAbsMinutes(a);
    const snapB = snapAbsMinutes(b);
    const label = isDot
      ? formatRelStamp(snapA)
      : `${formatRelStamp(snapA)} – ${formatRelStamp(snapB)}`;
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

  if (manip.value && manip.value.moved) {
    const m = manip.value;
    const snapStart = snapAbsMinutes(m.previewStartAbs);
    const snapEnd = snapAbsMinutes(m.previewEndAbs);
    const manipLanes = assignLanes(laneInputs());
    const lane = manipLanes.find((l) => l.id === m.id)?.lane ?? 0;
    const sx = motion.spineXForId(m.id, lane);
    let indAbs: number;
    let indLabel: string;
    if (m.mode === "resize-start") {
      indAbs = m.previewStartAbs;
      indLabel = formatRelStamp(snapStart);
    } else if (m.mode === "resize-end") {
      indAbs = m.previewEndAbs;
      indLabel = formatRelStamp(snapEnd);
    } else if (m.mode === "dot") {
      indAbs = m.previewStartAbs;
      indLabel = formatRelStamp(snapStart);
    } else {
      indAbs = (m.previewStartAbs + m.previewEndAbs) / 2;
      indLabel = `${formatRelStamp(snapStart)} – ${formatRelStamp(snapEnd)}`;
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
        `Start ${formatRelStamp(precision.value.startAbs)}`,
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
      if (
        precision.value.phase === "holding_end" &&
        precision.value.startAbs != null
      ) {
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
      const gLabel = formatRelStamp(precision.value.ghostAbs);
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
    const cue =
      precision.value.phase === "holding_start"
        ? "Precision · placing start — release to commit · Esc cancel"
        : precision.value.phase === "start_committed"
          ? "Precision · click-hold to place end · Esc cancel"
          : "Precision · placing end — release to save · Esc cancel";
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(cue).width;
    drawRoundedRect(ctx, AXIS_WIDTH + 12, 10, tw + 16, 22, 4);
    ctx.fillStyle = c.preview;
    ctx.globalAlpha = 0.92;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(cue, AXIS_WIDTH + 20, 21);
  }

  ctx.strokeStyle = c.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(AXIS_WIDTH + 0.5, 0);
  ctx.lineTo(AXIS_WIDTH + 0.5, cssH);
  ctx.stroke();
}

function loop() {
  if (axisLoadInActive) needsDraw = true;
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
  syncFocusedDayFromScroll();
  invalidate();
}

const scrollCoast = createScrollCoast({
  blocked: () => dayPickActive.value,
  getTop: () => scrollEl.value?.scrollTop ?? 0,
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
    syncFocusedDayFromScroll();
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

function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  if (precision.value.phase === "idle") return;
  e.preventDefault();
  e.stopPropagation();
  abortPrecision();
}

watch(
  () => props.members,
  () => {
    syncLanePrefsFromMembers();
    invalidate();
  },
  { deep: true },
);

watch(createMethod, () => {
  if (precision.value.phase !== "idle") abortPrecision();
  invalidate();
});

watch(() => props.selectedId, () => invalidate());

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
  if (visible && wasVisible === false) startAxisLoadIn();
});

watch(contentHeight, () => invalidate());
watch(viewportHeight, () => {
  invalidate();
  requestAnimationFrame(() => applyPendingScroll());
});

onMounted(async () => {
  const el = scrollEl.value;
  if (!el) return;
  loadLanePrefsFromStorage();
  syncLanePrefsFromMembers();
  resetSession();
  setViewportHeight(el.clientHeight);
  jumpToDay(1);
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
  await loadCreateMethod();
  rafId = requestAnimationFrame(loop);
  registerCreateAbort(abortIncompleteCreate);
  requestAnimationFrame(() => {
    applyPendingScroll();
    invalidate();
    requestAnimationFrame(() => startAxisLoadIn());
  });
});

onUnmounted(() => {
  registerCreateAbort(null);
  resetSession();
  cancelAnimationFrame(rafId);
  stopEdgeScroll();
  motion.clearSprings();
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

defineExpose({ abortIncompleteCreate });
</script>

<template>
  <div class="group-frame">
    <div ref="scrollEl" class="group-scroll">
      <div class="group-inner" :style="{ height: `${contentHeight}px` }">
        <canvas ref="canvasEl" class="group-canvas" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.group-frame {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
}
.group-scroll {
  width: 100%;
  height: 100%;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--color-bg);
  cursor: crosshair;
  touch-action: pan-y;
  scrollbar-width: none;
}
.group-scroll::-webkit-scrollbar {
  width: 0;
  height: 0;
}
.group-scroll.is-drawing {
  user-select: none;
  cursor: crosshair;
}
.group-inner {
  position: relative;
  width: 100%;
}
.group-canvas {
  position: sticky;
  top: 0;
  left: 0;
  display: block;
  pointer-events: none;
}
</style>
