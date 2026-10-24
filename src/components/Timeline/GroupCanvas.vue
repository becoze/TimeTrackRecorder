<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import { useCanvasShell } from "../../composables/useCanvasShell";
import { useGroupCreateMethod } from "../../composables/useGroupCreateMethod";
import { useGroupMembers } from "../../composables/useGroupMembers";
import { useGroupSandboxCamera } from "../../composables/useGroupSandboxCamera";
import { AXIS_WIDTH, DOT_RADIUS } from "../../lib/timeline/canvasKit/metrics";
import { snapAbsMinutes } from "../../lib/timeline/canvasKit/clock";
import { GROUP_LANES_KEY } from "../../lib/timeline/canvasKit/lanePrefs";
import type { GridDay } from "../../lib/timeline/canvasKit/axisLoadIn";
import type { CanvasEntry, LaneBand } from "../../lib/timeline/canvasKit/bands";
import type { GridLine, GridStyle, PaintFrame } from "../../lib/timeline/canvasKit/paintPasses";
import { GROUP_MAX_ABS_MIN, GROUP_SPAN_DAYS } from "../../lib/timeline/group";
import { formatRelHourLabel, formatRelStamp } from "../../lib/timeline/relAxis";
import { MINUTES_PER_DAY } from "../../lib/timeline/timeMath";
import type { GroupTemplateMember } from "../../lib/models/types";

const props = defineProps<{
  groupId: number;
  members: GroupTemplateMember[];
  selectedId: number | null;
}>();

const emit = defineEmits<{
  select: [id: number];
  empty: [];
}>();

const { createMethod, precisionBusy } = useGroupCreateMethod();
const { create: createMember, update: updateMember, showSaveError } = useGroupMembers();

const scrollEl = ref<HTMLElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);

const camera = useGroupSandboxCamera();
const { contentHeight, spacerPx, yAtAbs, absAtY, resetSession, jumpToDay } = camera;

function clampAbs(minutes: number): number {
  return Math.min(GROUP_MAX_ABS_MIN, Math.max(0, minutes));
}

/** Above Day 1 or below Day 7: no hits, no create. */
function outsideWorkspace(contentY: number): boolean {
  return contentY < spacerPx.value - 0.5 || contentY > yAtAbs(GROUP_MAX_ABS_MIN) + 0.5;
}

/** A member's span this frame: dragged, settling, or stored. */
function liveSpan(row: GroupTemplateMember): { start: number; end: number } {
  const m = shell.manip.value;
  if (m && m.id === row.id) {
    return { start: Math.min(m.previewStartAbs, m.previewEndAbs), end: Math.max(m.previewStartAbs, m.previewEndAbs) };
  }
  const y = shell.getYSettle();
  if (y && y.id === row.id) {
    return {
      start: Math.min(y.startSpring.value, y.endSpring.value),
      end: Math.max(y.startSpring.value, y.endSpring.value),
    };
  }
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
  const spacer = spacerPx.value;
  const first = Math.max(0, Math.floor((top - spacer) / dayH) - margin);
  const last = Math.min(Math.ceil((top + cssH - spacer) / dayH) + margin, GROUP_SPAN_DAYS);
  const days: GridDay[] = [];
  for (let index = first; index < last; index++) days.push({ index, top: spacer + index * dayH - top });
  return days;
}

function groupHourLine(dayIndex: number, hour: number): GridLine {
  if (hour === 0 || hour === 24) {
    const cap = hour === 24 && dayIndex === GROUP_SPAN_DAYS - 1;
    return { stroke: "border", alpha: 0.88, width: cap ? 2.75 : 1.75, dash: [] };
  }
  return { stroke: "ghost", alpha: hour % 6 === 0 ? 0.55 : 0.28, width: 1, dash: [2, 6] };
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

async function persistSpan(id: number, startAbs: number, endAbs: number) {
  const start = clampAbs(Math.min(startAbs, endAbs));
  const end = clampAbs(Math.max(startAbs, endAbs));
  await updateMember(id, {
    offset_min: start,
    duration_min: Math.max(0, end - start),
  });
}

const shell = useCanvasShell<GroupTemplateMember>({
  scrollEl,
  canvasEl,
  camera: { ...camera, syncFocusedFromScroll: camera.syncFocusedDayFromScroll },
  clock: {
    absAtY,
    snap: snapAbsMinutes,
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
  lanesKey: GROUP_LANES_KEY,
  createMethod,
  precisionBusy,
  selectedId: () => props.selectedId,
  storedSpan: (id) => {
    const row = props.members.find((m) => m.id === id);
    if (!row) return null;
    return { startAbs: row.offset_min, endAbs: row.offset_min + row.duration_min, uuid: row.uuid, keepDoing: false };
  },
  persistCreate: async (startAbs, endAbs) => {
    const start = clampAbs(Math.max(0, Math.min(startAbs, endAbs)));
    const end = clampAbs(Math.max(startAbs, endAbs));
    const row = await createMember({
      offset_min: start,
      duration_min: Math.max(0, end - start),
    });
    return { id: row.id };
  },
  persistSettle: async (settled) => {
    try {
      await persistSpan(settled.id, settled.commitStartAbs, settled.commitEndAbs);
    } catch (err) {
      // The store row is unchanged, so the settle falls back to the stored span.
      showSaveError(err, "Group manip save failed");
    }
  },
  onSelect: (id) => emit("select", id),
  onEmptyDown: () => emit("empty"),
  onCreated: (id, fromSpineX) => {
    emit("select", id);
    shell.settleAfterCreate(id, 0, fromSpineX);
  },
  rejectCreateAt: outsideWorkspace,
});

watch(
  () => props.members,
  () => shell.invalidate(),
  { deep: true },
);

onMounted(() => {
  shell.reloadLanePrefs();
  resetSession();
  shell.attach();
  jumpToDay(1);
  shell.startLoop();
  shell.reveal();
});

onUnmounted(() => {
  resetSession();
});

defineExpose({ abortIncompleteCreate: shell.abortIncompleteCreate });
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
