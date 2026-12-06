<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import CanvasViewport from "./CanvasViewport.vue";
import StationOverlay from "./StationOverlay.vue";
import { useCanvasShell, type DropCommit, type SelectedStation } from "../../composables/useCanvasShell";
import { useGroupCreateMethod } from "../../composables/useGroupCreateMethod";
import { useGroupMembers } from "../../composables/useGroupMembers";
import { deleteMember } from "../../composables/deleteActivity";
import { showDeleteFailed } from "../../composables/deleteToast";
import { groupHistory } from "../../composables/canvasHistory";
import { registerStyles } from "../../composables/canvasStyles";
import { onRowPresence } from "../../composables/rowPresence";
import { useCanvasHistory } from "../../composables/useCanvasHistory";
import { useGroupSandboxCamera } from "../../composables/useGroupSandboxCamera";
import { AXIS_WIDTH, DOT_RADIUS } from "../../lib/timeline/canvasKit/metrics";
import type { GridDay } from "../../lib/timeline/canvasKit/axisLoadIn";
import { visibleGridDays, type CanvasEntry, type LaneBand } from "../../lib/timeline/canvasKit/bands";
import { MAJOR_LINE, MINOR_LINE, type GridLine, type GridStyle, type PaintFrame } from "../../lib/timeline/canvasKit/paintPasses";
import { GROUP_MAX_ABS_MIN, GROUP_SPAN_DAYS } from "../../lib/timeline/group";
import { formatRelHourLabel, formatRelStamp } from "../../lib/timeline/relAxis";
import { MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import type { GroupTemplateMember } from "../../lib/models/types";
import type { StepHint } from "../../lib/history/step";
import { heldPatches, junctionHint, stationFields, type StationSpan } from "../../lib/timeline/stationMoves";

const props = defineProps<{
  groupId: number;
  members: GroupTemplateMember[];
  selectedId: number | null;
}>();

const emit = defineEmits<{
  select: [id: number];
  empty: [];
  /** A member deleted from its station menus (V3.4 T70): the view clears and prunes as for the pane's. */
  deleted: [id: number];
}>();

const { createMethod, precisionBusy } = useGroupCreateMethod();

const host = ref<InstanceType<typeof CanvasViewport> | null>(null);
const scrollEl = computed(() => host.value?.scrollEl ?? null);
const canvasEl = computed(() => host.value?.canvasEl ?? null);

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
    uuid: row.uuid,
    row,
    colour: row.colour,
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

/** A settled move or resize, with a drop's columns and bend, held in the member's position session (V3.4 T68, T65). */
function holdSpan(settled: DropCommit, hint: StepHint | null) {
  holdMember(settled.id, { ...memberSpan(settled.commitStartAbs, settled.commitEndAbs), ...stationFields(settled) }, hint);
}

/** A span as a member's fields, inside the workspace. */
function memberSpan(a: number, b: number) {
  const start = clampAbs(Math.min(a, b));
  const end = clampAbs(Math.max(a, b));
  return { offset_min: start, duration_min: Math.max(0, end - start) };
}

/** A junction moved as a whole (V3.4 T65 junction mode; CP-31), or a Sort or Curve (T66, T67; CP-35): every member in one held step. */
function holdJunction(moves: { id: number; after: StationSpan }[], owner: SelectedStation, hint?: StepHint) {
  holdMembers(heldPatches(moves, (_id, s) => memberSpan(s.startAbs, s.endAbs)), owner.id, hint ?? junctionHint(owner));
}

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
    const row = props.members.find((m) => m.id === id);
    if (!row) return null;
    return {
      startAbs: row.offset_min,
      endAbs: row.offset_min + row.duration_min,
      uuid: row.uuid,
      keepDoing: false,
      startCol: row.start_col,
      endCol: row.end_col,
      startSlot: row.start_slot,
      endSlot: row.end_slot,
      turnMin: row.turn_min,
    };
  },
  persistCreate: async (startAbs, endAbs, place) => {
    const start = clampAbs(Math.max(0, Math.min(startAbs, endAbs)));
    const end = clampAbs(Math.max(startAbs, endAbs));
    const row = await createMember({
      offset_min: start,
      duration_min: Math.max(0, end - start),
      start_col: place.col,
      start_slot: place.slot,
    });
    return { id: row.id };
  },
  persistColumns: async (id, columns) => {
    holdMember(id, stationFields({ columns }));
  },
  persistGroup: holdJunction,
  persistSettle: async (settled) => {
    if (settled.menuVerb) {
      holdSpan(settled, { verb: settled.menuVerb });
      return;
    }
    const partner = settled.joinedTo == null ? undefined : props.members.find((m) => m.id === settled.joinedTo);
    holdSpan(settled, partner ? { verb: "join", partner } : null);
  },
  onSelect: (id) => emit("select", id),
  onEmptyDown: () => emit("empty"),
  onCreated: (id, fromSpineX) => {
    emit("select", id);
    shell.settleAfterCreate(id, 0, fromSpineX);
  },
  rejectCreateAt: outsideWorkspace,
});

// Members on screen ease to what changed (the motion core, V3.4 T62 A13).
watch(
  () => props.members,
  () => shell.syncRows(),
  { deep: true },
);

let unregisterStyles: (() => void) | null = null;
// Members entering and leaving (V3.4 T70 Q14): a new member, a delete, an undo or redo of either.
const stopPresence = onRowPresence(groupHistory(props.groupId), shell.rowsPresence);

onMounted(() => {
  resetSession();
  shell.attach();
  unregisterStyles = registerStyles(groupHistory(props.groupId), {
    run: (id) => void shell.runStyle(id),
    preview: shell.setPreview,
    previewed: () => shell.stylePreview.value?.id ?? null,
  });
  jumpToDay(1);
  shell.startLoop();
  shell.reveal();
});

/** After an undo, redo or jump: when no changed member shows, move to the first one (V3.4 T63 Q20). */
function revealChanged(ids: number[]) {
  const rows = ids.flatMap((id) => props.members.find((m) => m.id === id) ?? []);
  const el = scrollEl.value;
  if (rows.length === 0 || !el) return;
  const top = el.scrollTop;
  const bottom = top + el.clientHeight;
  const shows = rows.some((m) => yAtAbs(m.offset_min + m.duration_min) >= top && yAtAbs(m.offset_min) <= bottom);
  if (!shows) camera.animateJumpToAbs(rows[0].offset_min);
}

const stopHistoryReveal = useCanvasHistory().onApplied((key, ids) => {
  if (key === groupHistory(props.groupId)) revealChanged(ids.member);
});

onUnmounted(() => {
  unregisterStyles?.();
  resetSession();
  stopHistoryReveal();
  stopPresence();
});

/** The selected member, for its station menus' colour and name (no Now or play / pause here, T65 Q10). */
const selectedRow = computed(() => props.members.find((m) => m.id === props.selectedId));

/** The station menus' delete (V3.4 T70 Q3, Q13): the member pane's action; a failure as a toast. */
function onMenuDelete() {
  const id = props.selectedId;
  if (id != null) deleteMember(id).then(() => emit("deleted", id), showDeleteFailed);
}

defineExpose({ abortIncompleteCreate: shell.abortIncompleteCreate });
</script>

<template>
  <CanvasViewport ref="host" :content-height="contentHeight" @keydown="shell.onStationKey">
    <StationOverlay
      :shell="shell"
      :colour="selectedRow?.colour ?? ''"
      :topic="selectedRow?.topic || 'untitled'"
      delete-label="Delete member"
      @delete="onMenuDelete"
    />
  </CanvasViewport>
</template>
