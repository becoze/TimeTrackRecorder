<script setup lang="ts">
import { computed, ref } from "vue";

const props = defineProps<{
  minutes: number;
}>();

const emit = defineEmits<{
  "update:minutes": [n: number];
}>();

const dragging = ref<"h" | "m" | null>(null);

const hour12 = computed(() => {
  const h24 = Math.floor(props.minutes / 60) % 24;
  const h = h24 % 12;
  return h === 0 ? 12 : h;
});

const minute = computed(() => props.minutes % 60);
const isPm = computed(() => Math.floor(props.minutes / 60) % 24 >= 12);

const hourAngle = computed(() => (hour12.value % 12) * 30);
const minuteAngle = computed(() => minute.value * 6);

const label = computed(() => {
  const h = Math.floor(props.minutes / 60) % 24;
  const m = props.minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
});

const CX = 80;
const CY = 80;
const RIM = 62;
const NUM_R = 48;
const HANDLE_R = 7;

function xy(angleDeg: number, r: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: CX + r * Math.sin(rad),
    y: CY - r * Math.cos(rad),
  };
}

const hourTip = computed(() => xy(hourAngle.value, RIM));
const minuteTip = computed(() => xy(minuteAngle.value, RIM));

const hourMarks = Array.from({ length: 12 }, (_, i) => {
  const n = i === 0 ? 12 : i;
  const ang = i * 30;
  return { n, num: xy(ang, NUM_R), dot: xy(ang, RIM) };
});

function setFromAngle(
  kind: "h" | "m",
  clientX: number,
  clientY: number,
  el: SVGSVGElement,
) {
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  let deg = (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI + 90;
  if (deg < 0) deg += 360;
  const h24base = isPm.value ? 12 : 0;
  if (kind === "h") {
    const slot = Math.round(deg / 30) % 12;
    const h12 = slot === 0 ? 12 : slot;
    const h24 = h12 === 12 ? h24base : h24base + h12;
    emit("update:minutes", h24 * 60 + minute.value);
  } else {
    const m = Math.round(deg / 6) % 60;
    emit("update:minutes", Math.floor(props.minutes / 60) * 60 + m);
  }
}

function onPointerDown(kind: "h" | "m", e: PointerEvent) {
  dragging.value = kind;
  const svg = (e.currentTarget as SVGElement).ownerSVGElement;
  if (!svg) return;
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
  setFromAngle(kind, e.clientX, e.clientY, svg);
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return;
  const svg = e.currentTarget as SVGSVGElement;
  setFromAngle(dragging.value, e.clientX, e.clientY, svg);
}

function onPointerUp() {
  dragging.value = null;
}

function setAmpm(pm: boolean) {
  const h = Math.floor(props.minutes / 60);
  const onPm = h >= 12;
  if (pm === onPm) return;
  emit("update:minutes", (pm ? h + 12 : h - 12) * 60 + minute.value);
}
</script>

<template>
  <div class="clock-wrap">
    <svg
      class="clock"
      viewBox="0 0 160 160"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp"
      @pointercancel="onPointerUp"
    >
      <circle class="face" :cx="CX" :cy="CY" :r="RIM" />
      <circle
        v-for="m in hourMarks"
        :key="'d' + m.n"
        :cx="m.dot.x"
        :cy="m.dot.y"
        r="2.2"
        class="hour-dot"
      />
      <text
        v-for="m in hourMarks"
        :key="'n' + m.n"
        :x="m.num.x"
        :y="m.num.y"
        class="num"
        text-anchor="middle"
        dominant-baseline="middle"
      >
        {{ m.n }}
      </text>
      <text
        :x="CX"
        :y="CY"
        class="dim-time"
        text-anchor="middle"
        dominant-baseline="middle"
      >
        {{ label }}
      </text>
      <line
        :x1="CX"
        :y1="CY"
        :x2="hourTip.x"
        :y2="hourTip.y"
        class="hand"
      />
      <line
        :x1="CX"
        :y1="CY"
        :x2="minuteTip.x"
        :y2="minuteTip.y"
        class="hand"
      />
      <circle :cx="CX" :cy="CY" r="4" class="pivot" />
      <circle
        :cx="hourTip.x"
        :cy="hourTip.y"
        :r="HANDLE_R"
        class="grip"
        @pointerdown="onPointerDown('h', $event)"
      />
      <circle
        :cx="minuteTip.x"
        :cy="minuteTip.y"
        :r="HANDLE_R"
        class="grip"
        @pointerdown="onPointerDown('m', $event)"
      />
    </svg>
    <div class="ampm" role="group" aria-label="AM or PM">
      <button type="button" :class="{ on: !isPm }" @click="setAmpm(false)">
        AM
      </button>
      <button type="button" :class="{ on: isPm }" @click="setAmpm(true)">
        PM
      </button>
    </div>
  </div>
</template>

<style scoped>
.clock-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  width: min(100%, 12.5rem);
}
.clock {
  width: 100%;
  height: auto;
  aspect-ratio: 1;
  touch-action: none;
  overflow: visible;
}
.face {
  fill: color-mix(in srgb, #e8dcc8 16%, var(--color-surface));
  stroke: var(--color-text-muted);
  stroke-width: 1.4;
}
.hour-dot {
  fill: var(--color-text);
}
.num {
  font-size: 11px;
  font-weight: 600;
  fill: var(--color-text);
  pointer-events: none;
}
.dim-time {
  font-size: 22px;
  font-weight: 600;
  fill: color-mix(in srgb, var(--color-text-muted) 55%, transparent);
  pointer-events: none;
}
.hand {
  stroke: var(--color-text-muted);
  stroke-width: 2;
  stroke-linecap: round;
}
.pivot {
  fill: var(--color-text-muted);
}
.grip {
  fill: var(--color-surface);
  stroke: var(--color-text-muted);
  stroke-width: 1.6;
  cursor: grab;
  filter: drop-shadow(0 1px 1px color-mix(in srgb, var(--color-text) 18%, transparent));
}
.ampm {
  display: flex;
  width: 100%;
  max-width: 8.5rem;
  border: 1px solid var(--color-border);
  border-radius: 999px;
  overflow: hidden;
  background: var(--color-surface);
  box-shadow: 0 1px 2px color-mix(in srgb, var(--color-text) 8%, transparent);
}
.ampm button {
  flex: 1 1 50%;
  border: none;
  background: transparent;
  color: var(--color-text);
  font-size: 12px;
  font-weight: 600;
  padding: 5px 0;
  cursor: pointer;
}
.ampm button.on {
  background: var(--color-text);
  color: var(--color-surface);
}
</style>
