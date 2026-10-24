<script setup lang="ts">
// One resizable two-pane frame (V3.3 T49): Home and the group sandbox. Main pane | gutter | info
// pane, each at least 300px; dragging the gutter sets the main width (equal halves until then), a
// window resize re-clamps it. The info pane's editor ⇄ summary swap fades (V2.2 T07); with
// Reduce motion on, the transition has no name, so the swap is instant.
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import {
  infoPaneTransition,
  infoPaneTransitionCssVars,
} from "../../lib/motion/infoPaneTransition";

const MIN_PANE_PX = 300;
const GUTTER_PX = 5;

defineProps<{
  /** Accessible name of the gutter, e.g. "Resize timeline and review". */
  gutterLabel: string;
}>();

const { effectiveReduce } = useReduceMotion();
const infoTransitionName = computed(() =>
  effectiveReduce.value ? undefined : "info-pane",
);
const infoCssVars = infoPaneTransitionCssVars();

const rootRef = ref<HTMLElement | null>(null);
/** null = equal flex halves until first drag */
const leftWidthPx = ref<number | null>(null);
const dragging = ref(false);

function clampLeft(px: number, containerW: number): number {
  const max = containerW - MIN_PANE_PX - GUTTER_PX;
  return Math.max(MIN_PANE_PX, Math.min(max, px));
}

function onGutterPointerDown(e: PointerEvent) {
  const root = rootRef.value;
  if (!root) return;
  e.preventDefault();
  dragging.value = true;
  const rect = root.getBoundingClientRect();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

  const onMove = (ev: PointerEvent) => {
    leftWidthPx.value = clampLeft(ev.clientX - rect.left, rect.width);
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
  const left = leftWidthPx.value;
  if (!root || left == null) return;
  leftWidthPx.value = clampLeft(left, root.getBoundingClientRect().width);
}

const mainPaneStyle = computed(() => {
  if (leftWidthPx.value == null) {
    return { flex: "1 1 50%", minWidth: `${MIN_PANE_PX}px` };
  }
  return {
    flex: `0 0 ${leftWidthPx.value}px`,
    width: `${leftWidthPx.value}px`,
    minWidth: `${MIN_PANE_PX}px`,
  };
});

onMounted(() => {
  window.addEventListener("resize", onWindowResize);
});

onUnmounted(() => {
  window.removeEventListener("resize", onWindowResize);
});
</script>

<template>
  <div
    ref="rootRef"
    class="split"
    :class="{ 'split--dragging': dragging }"
    :style="infoCssVars"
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

    <div class="pane pane-info">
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

.pane-main {
  display: flex;
  flex-direction: column;
}

.pane-info {
  flex: 1 1 50%;
  min-width: 300px;
  position: relative;
  background: var(--color-bg);
  border-left: 1px solid var(--color-border);
}

/* The editor or summary fills the info pane. */
.pane-info > :deep(*) {
  width: 100%;
  height: 100%;
  min-height: 0;
}

.gutter {
  flex: 0 0 5px;
  width: 5px;
  margin-left: -1px;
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
  left: 1px;
  width: 3px;
  border-radius: 1px;
  background: transparent;
  transition: background 120ms ease;
}

.gutter:hover::after,
.split--dragging .gutter::after {
  background: var(--color-border);
}

.gutter:focus-visible {
  outline: 2px solid var(--color-text-muted);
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
