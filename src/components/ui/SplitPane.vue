<script setup lang="ts">
// One resizable two-pane frame (V3.3 T49): Home and the group sandbox. Main pane | gutter | info
// pane, each slot at least 304px; dragging the gutter sets the main width (equal halves until then),
// a window resize re-clamps it. On the grid (V3.2 T25 Q2): the main slot is whole 16px squares and
// the 8px gutter is its trailing gap, so the info pane starts on a line. The info pane's editor ⇄
// summary swap fades (V2.2 T07); with Reduce motion on, the transition has no name, so the swap is
// instant.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { GAP_PX, snapDown } from "../../lib/layout/grid";
import {
  infoPaneTransition,
  infoPaneTransitionCssVars,
} from "../../lib/motion/infoPaneTransition";

const MIN_PANE_PX = 304;

const props = defineProps<{
  /** Accessible name of the gutter, e.g. "Resize timeline and review". */
  gutterLabel: string;
  /** The info pane's content as a soft block (Home, V3.4 T59 Q16). */
  soft?: boolean;
  /** On Home, compacting the activity list gives the reclaimed width to the map. */
  keepInfo?: boolean;
}>();

const { effectiveReduce } = useReduceMotion();
const infoTransitionName = computed(() =>
  effectiveReduce.value ? undefined : "info-pane",
);
const infoCssVars = infoPaneTransitionCssVars();

const rootRef = ref<HTMLElement | null>(null);
/** The main slot (pane + gutter); null = equal halves (CSS) until the first drag. */
const leftSlotPx = ref<number | null>(null);
let infoWidth = 0;
const dragging = ref(false);

function clampLeft(px: number, containerW: number): number {
  const max = containerW - MIN_PANE_PX;
  return snapDown(Math.max(MIN_PANE_PX, Math.min(max, px)));
}

function onGutterPointerDown(e: PointerEvent) {
  const root = rootRef.value;
  if (!root) return;
  e.preventDefault();
  dragging.value = true;
  const rect = root.getBoundingClientRect();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

  // + one gap: a press anywhere on the gutter keeps the slot it ends.
  const onMove = (ev: PointerEvent) => {
    leftSlotPx.value = clampLeft(ev.clientX - rect.left + GAP_PX, rect.width);
    infoWidth = rect.width - leftSlotPx.value;
  };
  const onUp = () => {
    dragging.value = false;
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onUp);
  };
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  window.addEventListener("pointercancel", onUp);
  onMove(e);
}

function onWindowResize() {
  const root = rootRef.value;
  const left = leftSlotPx.value;
  if (!root || left == null) return;
  const width = root.getBoundingClientRect().width;
  leftSlotPx.value = clampLeft(props.keepInfo ? width - infoWidth : left, width);
}

const mainPaneStyle = computed(() => {
  if (leftSlotPx.value == null) return {};
  const px = `${leftSlotPx.value - GAP_PX}px`;
  return { flex: `0 0 ${px}`, width: px };
});

const resize = new ResizeObserver(onWindowResize);
onMounted(() => { if (rootRef.value) resize.observe(rootRef.value); });
onUnmounted(() => resize.disconnect());
</script>

<template>
  <div
    ref="rootRef"
    class="split"
    :class="{ 'split--dragging': dragging }"
    :style="[infoCssVars, { '--pane-min': `${MIN_PANE_PX}px` }]"
  >
    <div class="pane pane-main" :style="mainPaneStyle">
      <slot name="main" />
    </div>

    <div
      class="gutter"
      role="separator"
      aria-orientation="vertical"
      :aria-label="gutterLabel"
      tabindex="0"
      @pointerdown="onGutterPointerDown"
    />

    <div class="pane pane-info" :class="{ 'pane-info--soft': soft }" data-grid="slot">
      <Transition :name="infoTransitionName" :mode="infoPaneTransition.vueMode">
        <slot name="info" />
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.split {
  display: flex;
  flex-direction: row;
  min-height: 0;
  overflow: hidden;
}

.split--dragging {
  cursor: col-resize;
  user-select: none;
}

.pane {
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

/* Equal halves until the first drag: the main slot is half the width, rounded down to a line. */
.pane-main {
  flex: 0 0 calc(round(down, 100% - var(--info-width, 50%), var(--grid)) - var(--gap));
  min-width: calc(var(--pane-min) - var(--gap));
  display: flex;
  flex-direction: column;
}

/* A slot, not a block: the editor or Review brings its own blocks (T25 CHK-1). */
.pane-info {
  flex: 1 1 0;
  min-width: var(--pane-min);
  position: relative;
  background: var(--color-bg);
}

/* Home's info pane is a soft block (V3.4 T59 Q16): the editor or Review takes the block corners
   and is clipped to them; the sandbox's stays square. */
.pane-info--soft > :deep(*) {
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  overflow: hidden;
}
/* The editor or summary fills the info pane. */
.pane-info > :deep(*) {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.gutter {
  flex: 0 0 var(--gap);
  width: var(--gap);
  z-index: 2;
  cursor: col-resize;
  touch-action: none;
  background: transparent;
  position: relative;
}

.gutter::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 3px;
  width: 2px;
  border-radius: 1px;
  background: transparent;
  transition: background 120ms ease;
}

.gutter:hover::after,
.split--dragging .gutter::after {
  background: var(--color-border);
}

.gutter:focus-visible {
  outline-offset: -2px;
}

/* Editor ⇄ summary: fade + slight slide from the right. The content comes in through the slot,
   so the transition classes are matched under this component's own pane. */
.pane-info :deep(.info-pane-enter-active) {
  transition:
    opacity var(--info-enter-ms) var(--info-ease),
    transform var(--info-enter-ms) var(--info-ease);
}

.pane-info :deep(.info-pane-leave-active) {
  transition:
    opacity var(--info-leave-ms) var(--info-ease),
    transform var(--info-leave-ms) var(--info-ease);
}

.pane-info :deep(.info-pane-enter-from),
.pane-info :deep(.info-pane-leave-to) {
  opacity: 0;
  transform: translateX(var(--info-travel));
}
</style>
