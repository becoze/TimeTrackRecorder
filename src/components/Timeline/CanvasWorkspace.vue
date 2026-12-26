<script setup lang="ts">
import { ref, watch } from "vue";
import SplitPane from "../ui/SplitPane.vue";
import HomeTools from "./HomeTools.vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { infoPaneTransition, infoPaneTransitionCssVars } from "../../lib/motion/infoPaneTransition";

defineProps<{ groupKey?: string; gutterLabel: string }>();
const compact = ref(false);
const requestedCompact = ref(false);
const controls = ref<InstanceType<typeof HomeTools>>();
const { effectiveReduce } = useReduceMotion();
const sidebarMotion = infoPaneTransitionCssVars();

// Change the grid once between the two poses. Keeping one toolbar mounted preserves
// keyboard focus, History and preview state, and the canvas only resizes once.
watch([requestedCompact, effectiveReduce], ([next, still], _, onCleanup) => {
  const tools = controls.value?.$el as HTMLElement | undefined;
  if (!tools || still || compact.value === next) {
    compact.value = next;
    return;
  }
  const { enterMs, leaveMs, travelPx, ease } = infoPaneTransition;
  const left = `translateX(-${travelPx}px)`;
  // Keep the bottom card inside the window so it cannot add a scrollbar to Home.
  const below = "translateY(var(--side-gap))";
  let motion = tools.animate(
    { opacity: [1, 0], transform: ["none", next ? below : left] },
    { duration: leaveMs, easing: ease },
  );
  motion.onfinish = () => {
    compact.value = next;
    motion = tools.animate(
      { opacity: [0, 1], transform: [next ? left : below, "none"] },
      { duration: enterMs, easing: ease },
    );
  };
  onCleanup(() => {
    motion.onfinish = null;
    motion.cancel();
  });
});

</script>

<template>
  <div class="canvas-workspace" :class="{ compact }">
    <aside class="overview" :class="{ shifting: compact !== requestedCompact, still: effectiveReduce }" :style="sidebarMotion">
      <slot name="list" :compact="compact" />
      <HomeTools ref="controls" v-model:compact="requestedCompact" :class="{ vertical: compact }" :group-key="groupKey" />
    </aside>
    <SplitPane keep-info :gutter-label="gutterLabel">
      <template #main><slot name="main" /></template>
      <template #info><slot name="info" /></template>
    </SplitPane>
  </div>
</template>

<style scoped>
.canvas-workspace {
  width: 100%;
  height: 100%;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: var(--list-width) minmax(0, 1fr);
  min-width: 832px;
  min-height: 480px;
  --radius-block: var(--u-2);
  --info-width: clamp(304px, 28.5vw, 432px);
}
.canvas-workspace.compact {
  grid-template-columns: round(nearest, clamp(208px, 18vw, 240px), var(--grid)) minmax(0, 1fr);
}
.overview {
  position: relative;
  min-height: 0;
  z-index: 4;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--side-gap);
  padding: var(--side-gap);
}
.overview > *, .overview > :slotted(*) {
  background: var(--color-surface);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
}
.overview:not(.still) :slotted(.journey) {
  transition:
    opacity var(--info-enter-ms) var(--info-ease),
    translate var(--info-enter-ms) var(--info-ease);
}
.overview.shifting :slotted(.journey) {
  transition-duration: var(--info-leave-ms);
  opacity: 0;
  translate: var(--u-2) 0;
}
.compact .overview.shifting :slotted(.journey) { translate: calc(-1 * var(--u-2)) 0; }
.compact .overview {
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: 56px minmax(0, 1fr);
  gap: var(--u-1);
  padding-inline: var(--u-1);
}
.compact .map-tools { grid-area: 1 / 1; }
.canvas-workspace :deep(.pane-main) { background: var(--color-surface); }
.canvas-workspace :deep(.pane-info > .summary) {
  padding: var(--side-gap) var(--side-gap) 0 var(--gap);
}
.canvas-workspace :deep(.pane-info > :is(.property-editor, .member-pane, .builder)) {
  container: editor / inline-size;
  margin: var(--side-gap) var(--side-gap) var(--side-gap) var(--gap);
  height: calc(100% - 2 * var(--side-gap));
  width: calc(100% - var(--side-gap) - var(--gap));
  background: var(--color-surface);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  overflow: hidden;
}
</style>
