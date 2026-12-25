<script setup lang="ts">
import { computed, watch } from "vue";
import { washPlanColour } from "../../lib/timeline/planPaint";
import { columnAtSpineX } from "../../lib/timeline/canvasKit/laneSnap";
import CanvasViewport from "./CanvasViewport.vue";
import StationOverlay from "./StationOverlay.vue";
import { useCanvasShell } from "../../composables/useCanvasShell";
import { canvasViewport, useCanvasHost } from "../../composables/useCanvasHost";
import { useGroupCreateMethod } from "../../composables/useGroupCreateMethod";
import { useGroupMembers } from "../../composables/useGroupMembers";
import { deleteMember } from "../../composables/deleteActivity";
import { groupHistory } from "../../composables/canvasHistory";
import { useGroupSandboxCamera } from "../../composables/useGroupSandboxCamera";
import { AXIS_WIDTH, DOT_RADIUS } from "../../lib/timeline/canvasKit/metrics";
import type { GridDay } from "../../lib/timeline/canvasKit/axisLoadIn";
import { visibleGridDays, type CanvasEntry, type LaneBand } from "../../lib/timeline/canvasKit/bands";
import { MAJOR_LINE, MINOR_LINE, type GridLine, type GridStyle, type PaintFrame } from "../../lib/timeline/canvasKit/paintPasses";
import { GROUP_MAX_ABS_MIN, GROUP_SPAN_DAYS } from "../../lib/timeline/group";
import { formatRelHourLabel, formatRelStamp } from "../../lib/timeline/relAxis";
import { MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import type { GroupTemplateMember } from "../../lib/models/types";
import { heldWrites } from "../../lib/timeline/stationMoves";

const props = defineProps<{
  groupId: number;
  preview?: boolean;
  members: GroupTemplateMember[];
  muted?: Set<number>;
  hovered?: number | null;
  selectedId: number | null;
}>();

const emit = defineEmits<{
  select: [id: number];
  empty: [];
  /** A member deleted from its station menus (V3.4 T70): the view clears and prunes as for the pane's. */
  deleted: [id: number];
}>();

const { createMethod, precisionBusy } = useGroupCreateMethod();
const byId = computed(() => new Map(props.members.map((member) => [member.id, member])));
const memberById = (id: number) => byId.value.get(id);

const { host, scrollEl, canvasEl } = canvasViewport();

const camera = useGroupSandboxCamera();
const { contentHeight, spacerPx, yAtAbs, absAtY, resetSession, jumpToDay } = camera;
const { create: createMember, hold: holdMember, holdMany: holdMembers } = useGroupMembers();

function clampAbs(minutes: number): number {
  return Math.min(GROUP_MAX_ABS_MIN, Math.max(0, minutes));
}

/** Above Day 1 or below Day 7: no hits, no create. */
function outsideWorkspace(contentY: number): boolean {
  return contentY < spacerPx.value - 0.5 || contentY > yAtAbs(GROUP_MAX_ABS_MIN) + 0.5;
}

/** A member's span this frame: dragged or settling (from the shell), else stored. */
function liveSpan(row: GroupTemplateMember): { start: number; end: number } {
  const moving = shell.movingSpan(row.id);
  if (moving) return { start: moving.startAbs, end: moving.endAbs };
  return { start: row.offset_min, end: row.offset_min + row.duration_min };
}

/** One member as the shell sees it: one piece across the 7 days (never split at midnight). */
function memberEntry(row: GroupTemplateMember): CanvasEntry<GroupTemplateMember> {
  const span = liveSpan(row);
  return {
    id: row.id,
    row,
    colour: props.muted?.has(row.id) && row.id !== props.hovered ? washPlanColour(row.colour) : row.colour,
    topic: row.topic,
    startAbs: span.start,
    endAbs: span.end,
    startCol: row.start_col,
    endCol: row.end_col,
    turnMin: row.turn_min,
    startSlot: row.start_slot,
    endSlot: row.end_slot,
    seg: {
      startMinutes: span.start,
      endMinutes: span.end,
      isDot: span.end - span.start < 0.01,
      openTop: false,
      openBottom: false,
      labelled: true,
    },
    endHitR: DOT_RADIUS + 6,
  };
}

/** The sandbox is one lane band: all members packed together from Day 1 00:00. */
function band(days: GridDay[], top: number): LaneBand<GroupTemplateMember> {
  return {
    days,
    dayStartAbs: 0,
    entries: props.members.map(memberEntry),
    ownsJunction: () => true,
    yAt: (minutes) => yAtAbs(minutes) - top,
  };
}

function gridDays(top: number, cssH: number, dayH: number, margin: number): GridDay[] {
  return visibleGridDays(top, cssH, dayH, margin, { offsetPx: spacerPx.value, dayCount: GROUP_SPAN_DAYS });
}

/** Day boundaries mark the 7-day workspace (heavier at its end); hours use the shared family. */
function groupHourLine(dayIndex: number, hour: number): GridLine {
  if (hour === 0 || hour === 24) {
    const cap = hour === 24 && dayIndex === GROUP_SPAN_DAYS - 1;
    return { stroke: "border", alpha: 0.88, width: cap ? 2.75 : 1.75, dash: [] };
  }
  return hour % 6 === 0 ? MAJOR_LINE : MINOR_LINE;
}

/** Background above Day 1 and below Day 7. */
function paintOutsideWorkspace(frame: PaintFrame) {
  const { ctx, c, cssW, cssH, top, dayH } = frame;
  const spacer = spacerPx.value;
  const spacerView = spacer - top;
  if (spacerView > 0) {
    ctx.fillStyle = c.bg;
    ctx.fillRect(AXIS_WIDTH, 0, cssW - AXIS_WIDTH, spacerView);
  }
  const workspaceBottom = spacer + GROUP_SPAN_DAYS * dayH - top;
  if (workspaceBottom < cssH) {
    ctx.fillStyle = c.bg;
    ctx.fillRect(AXIS_WIDTH, Math.max(0, workspaceBottom), cssW - AXIS_WIDTH, cssH - Math.max(0, workspaceBottom));
  }
}

const groupGrid: GridStyle = {
  labelKey: (dayIndex, hour) => `${dayIndex}|${hour}`,
  labelText: (dayIndex, hour) => formatRelHourLabel(dayIndex * MINUTES_PER_DAY + hour * 60),
  hourLine: (_frame, dayIndex, hour) => groupHourLine(dayIndex, hour),
  dayBottomWidth: (dayIndex) => (dayIndex === GROUP_SPAN_DAYS - 1 ? 2.75 : 1.75),
  beforeDays: paintOutsideWorkspace,
};

/** A span as a member's fields, inside the workspace. */
function memberSpan(a: number, b: number) {
  const start = clampAbs(Math.min(a, b));
  const end = clampAbs(Math.max(a, b));
  return { offset_min: start, duration_min: Math.max(0, end - start) };
}

/** Drops, columns and junction moves, held in the members' position sessions (V3.4 T68; one copy, T71). */
const writes = heldWrites({
  hold: holdMember,
  holdMany: holdMembers,
  fields: (_id, a, b) => memberSpan(a, b),
  partnerOf: memberById,
});

const shell = useCanvasShell<GroupTemplateMember>({
  scrollEl,
  canvasEl,
  camera: { ...camera, syncFocusedFromScroll: camera.syncFocusedDayFromScroll },
  clock: {
    absAtY,
    clamp: clampAbs,
    maxAbs: () => GROUP_MAX_ABS_MIN,
  },
  contentYAtAbs: (abs) => yAtAbs(abs),
  bands: {
    gridDays,
    paintBands: (top, cssH, dayH) => [band(gridDays(top, cssH, dayH, 1), top)],
    bandAtY: (contentY) => (outsideWorkspace(contentY) ? null : band([], 0)),
    bandAtAbs: () => band([], 0),
  },
  grid: groupGrid,
  stamp: formatRelStamp,
  createMethod,
  precisionBusy,
  selectedId: () => props.selectedId,
  storedSpan: (id) => {
    const row = memberById(id);
    if (!row) return null;
    return {
      startAbs: row.offset_min,
      endAbs: row.offset_min + row.duration_min,
      keepDoing: false,
      inPlan: false,
      startCol: row.start_col,
      endCol: row.end_col,
      startSlot: row.start_slot,
      endSlot: row.end_slot,
      turnMin: row.turn_min,
    };
  },
  persistCreate: async (startAbs, endAbs, aim) => {
    const start = clampAbs(Math.max(0, startAbs));
    const end = clampAbs(endAbs);
    const row = await createMember({
      offset_min: start,
      duration_min: Math.max(0, end - start),
      start_col: aim.startCol,
      start_slot: aim.startSlot,
      end_col: aim.endCol,
      end_slot: aim.endSlot,
    });
    return { id: row.id };
  },
  ...writes,
  hooks: { hoveredRow: () => props.hovered ?? null },
  onSelect: (id) => emit("select", id),
  onEmptyDown: () => emit("empty"),
  onCreated: (id) => emit("select", id),
  rejectCreateAt: outsideWorkspace,
});

watch(() => [props.muted, props.hovered], () => shell.invalidate());

// Members on screen ease to what changed (the motion core, V3.4 T62 A13).
watch(
  () => props.members,
  () => shell.syncRows(),
  { deep: true },
);

/** After an undo, redo or jump: when no changed member shows, move to the first one (V3.4 T63 Q20). */
function revealChanged(ids: number[]) {
  const rows = ids.flatMap((id) => memberById(id) ?? []);
  const el = scrollEl.value;
  if (rows.length === 0 || !el) return;
  const top = el.scrollTop;
  const bottom = top + el.clientHeight;
  const shows = rows.some((m) => yAtAbs(m.offset_min + m.duration_min) >= top && yAtAbs(m.offset_min) <= bottom);
  if (!shows) camera.animateJumpToAbs(rows[0].offset_min);
}

// Enter / leave, the undo reveal, the Sort and Curve runner and the menus' delete (V3.4 T71: one host).
const { onMenuDelete } = useCanvasHost(shell, {
  historyKey: groupHistory(props.groupId),
  table: "member",
  revealChanged,
  selectedId: () => props.selectedId,
  deleteRow: (id) => deleteMember(id).then(() => emit("deleted", id)),
  beforeAttach: resetSession,
  start: () => {
    jumpToDay(1, 0);
    camera.requestScrollTo(yAtAbs(0) - camera.viewportHeight.value / 8);
    shell.startLoop();
    shell.reveal();
  },
  stop: resetSession,
});

/** The selected member, for its station menus' colour and name (no Now or play / pause here, T65 Q10). */
const selectedRow = computed(() => props.selectedId == null ? undefined : memberById(props.selectedId));

function dropPoint(x: number, y: number) {
  const el = scrollEl.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return;
  return { offset: Math.round(absAtY(y - r.top + el.scrollTop)), col: columnAtSpineX(x - r.left) };
}
defineExpose({ dropPoint, abortIncompleteCreate: shell.abortIncompleteCreate });
</script>

<template>
  <CanvasViewport ref="host" :content-height="contentHeight" @keydown="!preview && shell.onStationKey($event)"
    @pointerdown.capture="preview && $event.stopPropagation()">
    <StationOverlay
      :shell="shell"
      :colour="selectedRow?.colour ?? ''"
      :topic="selectedRow?.topic || 'untitled'"
      delete-label="Delete member"
      @delete="onMenuDelete"
    />
  </CanvasViewport>
</template>
