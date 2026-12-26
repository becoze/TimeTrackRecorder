<script setup lang="ts">
import { computed, ref, watch, watchPostEffect } from "vue";
import Icon from "../ui/Icon.vue";
import { createPreviewFrame } from "../../lib/motion/createPreview";
import { linePath } from "../../lib/timeline/linePath";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import { useReduceMotion } from "../../composables/useReduceMotion";
import type { Corners } from "../../composables/useCorners";

const props = defineProps<{
  kind: "draw" | "precision" | "gap" | "corners" | "motion" | "exit";
  hours?: number;
  corners?: Corners;
  exitEnabled?: boolean;
}>();
const { effectiveReduce } = useReduceMotion();
const method = computed(() => props.kind === "draw" || props.kind === "precision" ? props.kind : null);
const playable = computed(() => !effectiveReduce.value && props.kind !== "gap" && props.kind !== "corners");
const run = ref(0);
let sequence = 0;

// The section mounts one playable example. Rekey its contents, never the hover target.
function play() {
  run.value = playable.value ? ++sequence : 0;
}
defineExpose({ play });
watch(effectiveReduce, (reduce) => {
  if (reduce) run.value = 0;
  else if (props.kind === "motion") play();
});
watch(() => props.exitEnabled, play);

function enter(event: PointerEvent) {
  if (event.pointerType !== "touch" && !run.value) play();
}

// Touch also fires pointerenter. Start on contact only, without taking over a scroll.
function touch(event: PointerEvent) {
  if (event.pointerType === "touch") play();
}

const sample = ref<HTMLCanvasElement>();
const pointer = ref<HTMLElement>();
const cue = ref("");
watchPostEffect((onCleanup) => {
  const el = sample.value;
  const ctx = el?.getContext("2d");
  if (!el || !ctx) return;
  const style = getComputedStyle(el);
  const scale = window.devicePixelRatio;
  el.width = 352 * scale;
  el.height = 136 * scale;
  ctx.scale(scale, scale);
  ctx.font = style.font;
  const text = style.color;
  ctx.fillStyle = text;
  const paper = style.getPropertyValue("--color-surface");
  const mark = style.getPropertyValue("--color-mark");
  const colour = COLOUR_CYCLE[1];
  function station(x: number, y: number) {
    if (!ctx) return;
    ctx.lineWidth = 3;
    ctx.fillStyle = paper;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  function line(x: number, y: number, endX: number, endY: number, ink: string, finished = true) {
    if (!ctx) return;
    const { points } = linePath({ x, y }, { x: endX, y: endY }, (y + endY) / 2);
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (const p of points) ctx.lineTo(p.x, p.y);
    ctx.stroke();
    station(x, y);
    if (finished) station(endX, endY);
  }

  const mode = method.value;
  if (mode) {
    const cursor = pointer.value;
    if (!cursor) return;
    const paint = (frame: ReturnType<typeof createPreviewFrame>) => {
      ctx.clearRect(0, 0, 352, 136);
      ctx.fillStyle = text;
      ctx.fillText("09:00", 24, 28);
      ctx.fillText("09:30", 24, 116);
      const progress = frame?.progress ?? 1;
      const x = 88 + 40 * progress;
      const y = 24 + 88 * progress;
      if (!frame || frame.start) line(88, 24, x, y, colour, !frame || frame.end);
      if (frame && (frame.held || frame.pulse > 0)) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(x, y, frame.held ? 14 + 6 * frame.pulse : 22 - 10 * frame.pulse, 0, Math.PI * 2);
        ctx.fillStyle = ctx.strokeStyle = mark;
        ctx.lineWidth = 2;
        if (frame.held) {
          ctx.globalAlpha = 0.16;
          ctx.fill();
        }
        ctx.globalAlpha = frame.held ? 1 : frame.pulse;
        ctx.stroke();
        ctx.restore();
      }
      cursor.style.transform = `translate(${x + 2}px, ${y + 2}px) scale(${frame?.held ? 0.8 : 1})`;
      cue.value = frame?.cue ?? (mode === "draw" ? "One continuous drag" : "Two separate clicks");
    };
    if (!run.value) return paint(null);
    const start = performance.now();
    let id: number;
    const tick = (now: number) => {
      const frame = createPreviewFrame(mode, now - start);
      if (!frame) { run.value = 0; return; }
      paint(frame);
      id = requestAnimationFrame(tick);
    };
    tick(start);
    onCleanup(() => cancelAnimationFrame(id));
  } else if (props.kind === "gap") {
    ctx.fillText("Focus", 136, 30);
    ctx.fillText(props.hours ? props.hours + "h free" : "No suggestion", 136, 72);
    ctx.fillText("Walk", 136, 118);
    if (props.hours) {
      ctx.strokeStyle = style.color;
      ctx.setLineDash([2, 5]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(116, 36);
      ctx.lineTo(116, 100);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    line(116, 8, 116, 36, COLOUR_CYCLE[1]);
    line(116, 100, 116, 128, COLOUR_CYCLE[7]);
  } else {
    ctx.fillText("09:00", 42, 24);
    ctx.fillText("09:30", 78, 116);
    line(116, 20, 156, 112, COLOUR_CYCLE[1]);
  }
});
const unit = computed(() => props.hours === 1 ? "hour" : "hours");
const caption = computed(() => ({
  draw: "Press and hold, drag to the end, then release. Click once for a Dot.",
  precision: "Click and release at the start. Move freely, then click and release at the end.",
  gap: !props.hours ? "Empty time is hidden." : `Gaps up to ${props.hours} ${unit.value} appear as dotted lines.`,
  corners: "",
  motion: effectiveReduce.value ? "The editor opens immediately." : "The editor slides into view.",
  exit: props.exitEnabled ? "Right-click to close one layer at a time." : "Right-click leaves the editor open.",
})[props.kind]);
</script>

<template>
  <div class="example">
    <component :is="playable ? 'button' : 'div'" :type="playable ? 'button' : undefined"
      class="illustration" :class="[kind, { run }]" :style="{ '--sample': COLOUR_CYCLE[1] }"
      :aria-label="playable ? 'Play ' + (method ?? kind) + ' example' : undefined"
      @pointerenter="enter" @pointerdown.passive="touch"
      @click="$event.detail === 0 && play()">
      <template v-if="kind === 'corners'">
        <span v-for="item in ['round', 'squircle']" :key="item" :class="[item, { chosen: item === corners }]">{{ item }}</span>
      </template>
      <span v-else class="scene" aria-hidden="true" @animationend="run = 0">
        <canvas ref="sample" />
        <template v-if="method">
          <span ref="pointer" class="pointer"><Icon name="pointer" /></span>
          <span class="instruction">
            <span>{{ method === 'draw' ? 'Draw' : 'Precision' }}</span>
            <b>{{ cue }}</b>
          </span>
        </template>
        <template v-if="kind === 'exit' || kind === 'motion'" :key="run">
          <span class="editor" :class="{ dismiss: exitEnabled }">
            <b>Focus</b><span>30 minutes</span>
          </span>
          <Icon v-if="kind === 'exit'" name="pointer" class="pointer" />
        </template>
      </span>
    </component>
    <div v-if="caption" class="caption">{{ caption }}</div>
  </div>
</template>

<style scoped>
.example { margin: var(--pad) 0; }
.illustration {
  display: flex;
  justify-content: center;
  align-items: center;
  overflow: hidden;
  width: 100%;
  padding: 0;
  border: 0;
  color: inherit;
  font: inherit;
  text-align: left;
  user-select: none;
  background: var(--color-bg);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
}
.caption { margin-top: var(--gap); color: var(--color-text-muted); }
.instruction {
  position: absolute;
  left: 184px;
  top: 50%;
  transform: translateY(-50%);
  display: grid;
  gap: var(--gap);
  white-space: nowrap;
}
.instruction span { color: var(--color-text-muted); }
.instruction b { font-size: var(--size-section); line-height: var(--lh-section); }
.corners { gap: var(--u-3); padding: var(--u-3); }
.corners span { display: grid; place-items: center; width: 136px; height: 96px; text-transform: capitalize; background: var(--color-surface); }
.chosen { font-weight: 700; }
.corners span { border-radius: var(--radius-block); corner-shape: var(--corner-shape); }
.round { --radius-block: var(--radius-round-example); --corner-shape: round; }
.squircle { --radius-block: var(--radius-squircle-example); --corner-shape: squircle; }
.scene { position: relative; width: 352px; flex: none; height: 136px; }
canvas { display: block; width: 100%; height: 100%; font-weight: 700; }
.editor { position: absolute; inset: 8px 24px 8px auto; width: 136px; background: var(--color-surface); border-radius: var(--radius-block); corner-shape: var(--corner-shape); overflow: hidden; }
.editor > * { display: block; padding: var(--pad); }
.editor b { background: var(--sample); }
.pointer { position: absolute; top: 0; left: 0; transform-origin: top left; }
.exit .pointer { transform: translate(174px, 58px); }
.motion.run .editor { animation: open 1.9s ease; }
.exit.run .editor.dismiss { animation: close 1.9s ease both; }
.exit.run .pointer { animation: press 1.9s; }
@keyframes open { 0%, 20% { opacity: 0; transform: translateX(64px); } 50%, 100% { opacity: 1; transform: none; } }
@keyframes close { 0%, 35% { opacity: 1; transform: none; } 55%, 100% { opacity: 0; transform: translateX(64px); } }
@keyframes press { 20%, 42% { transform: translate(174px, 58px); } 31% { transform: translate(174px, 58px) scale(.65); } }
</style>
