<script setup lang="ts">
import { computed, ref, watchPostEffect } from "vue";
import type { GroupTemplateMember } from "../../lib/models/types";
import { bendCentreY, linePath } from "../../lib/timeline/linePath";
import { formatDuration } from "../../lib/review/daySummary";
import { formatRelStamp } from "../../lib/timeline/relAxis";
import { stationX } from "../../lib/timeline/canvasKit/laneGeometry";

const props = defineProps<{
  members: GroupTemplateMember[];
  end: number;
  highlight: number | null;
  muted: (id: number) => boolean;
}>();

const paths = computed(() => {
  const coords = props.members.map(m => ({
    m, x: stationX(m.start_col ?? 0, m.start_slot),
    x2: stationX(m.end_col ?? m.start_col ?? 0, m.end_slot),
  }));
  const xs = coords.flatMap(c => [c.x, c.x2]);
  const lo = Math.min(...xs);
  const width = Math.max(...xs) - lo;
  const xAt = (v: number) => 142 + (v - lo - width / 2) * Math.min(1, 144 / (width || 1));
  const yAt = (v: number) => 14 + v * 148 / (props.end || 1);
  return coords.map(({ m, x, x2 }) => {
    const a = { x: xAt(x), y: yAt(m.offset_min) };
    const b = { x: xAt(x2), y: yAt(m.offset_min + m.duration_min) };
    const { points } = linePath(a, b, bendCentreY(a.y, b.y, m.turn_min, m.duration_min));
    return { m, a, b, points };
  });
});

const canvas = ref<HTMLCanvasElement>();
watchPostEffect(() => {
  const el = canvas.value;
  const ctx = el?.getContext("2d");
  if (!el || !ctx) return;
  const styles = getComputedStyle(el);
  const scale = window.devicePixelRatio * 2;
  el.width = 240 * scale;
  el.height = 176 * scale;
  ctx.scale(scale, scale);
  ctx.font = styles.font;
  const ticks = props.end ? [0, props.end / 2, props.end] : [0];
  ticks.forEach((t, i) => {
    const y = 14 + i * 74;
    ctx.fillStyle = styles.color;
    ctx.fillText(t < 1440 ? formatRelStamp(t) : formatDuration(t), 2, y + 4, 54);
    ctx.fillStyle = styles.getPropertyValue("--color-border");
    ctx.fillRect(58, y, 174, 1);
  });
  drawMembers(ctx, styles.getPropertyValue("--color-surface"));
});

function drawMembers(ctx: CanvasRenderingContext2D, surface: string) {
  for (const { m, a, b, points } of paths.value) {
    const active = props.highlight === m.id;
    ctx.globalAlpha = !active && (props.muted(m.id) || props.highlight != null) ? 0.24 : 1;
    ctx.strokeStyle = m.colour;
    ctx.lineWidth = active ? 6 : 4;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    drawStations(ctx, m, surface, a, b);
  }
}

function drawStations(ctx: CanvasRenderingContext2D, m: GroupTemplateMember, surface: string, a: { x: number; y: number }, b: typeof a) {
  ctx.lineWidth = 2;
  ctx.fillStyle = m.duration_min ? surface : m.colour;
  for (const p of m.duration_min ? [a, b] : [a]) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, m.duration_min ? 3 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
}
</script>

<template>
  <canvas ref="canvas" aria-label="Relative timeline" role="img" />
</template>

<style scoped>
canvas { display: block; margin: var(--pad) auto; width: min(100%, 416px, 42vh); height: auto; color: var(--color-text-muted); font-size: var(--size-label); }
</style>
