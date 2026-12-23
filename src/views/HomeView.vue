<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import TimelineView from "./TimelineView.vue";
import ReviewView from "./ReviewView.vue";
import PropertyEditor from "../components/Editor/PropertyEditor.vue";
import SplitPane from "../components/ui/SplitPane.vue";
import HomeTools from "../components/Timeline/HomeTools.vue";
import ActivityJourney from "../components/Review/ActivityJourney.vue";
import { provideHomeReview } from "../composables/useHomeReview";
import { useActivities } from "../composables/useActivities";
import { usePlans } from "../composables/usePlans";
import { useHomeLoadToast } from "../composables/useHomeLoadToast";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { utcIsoToLocalParts } from "../lib/timeline/aoInterval";
import { useRightClickExit } from "../composables/useRightClickExit";
import { useReduceMotion } from "../composables/useReduceMotion";
import { infoPaneTransition, infoPaneTransitionCssVars } from "../lib/motion/infoPaneTransition";
import {
  isHomeTextEditTarget,
  peelCalOrCreate,
} from "../lib/desktop/homeBack";

const route = useRoute();
const router = useRouter();
const { selectedId, dismiss, select, activities, load } = useActivities();
// Home owns the activities and plans loads; the canvas, editor and Review read them.
void load();
void usePlans().load();
// A failed load is said, never shown as an empty timeline (V3.2 T50).
useHomeLoadToast();
const { armCanvasFollow } = useTimelineViewport();
const hasEditor = computed(() => selectedId.value != null);
const compact = ref(false);
const requestedCompact = ref(false);
const controls = ref<InstanceType<typeof HomeTools>>();
const { effectiveReduce } = useReduceMotion();
const sidebarMotion = infoPaneTransitionCssVars();
provideHomeReview();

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

const { rightClickExit } = useRightClickExit();

/** T11: Cal peel → cancel create → dismiss selection. */
async function onHomeContextMenu(e: MouseEvent) {
  if (!rightClickExit.value) return;
  if (isHomeTextEditTarget(e.target)) return;
  e.preventDefault();
  e.stopPropagation();
  if (peelCalOrCreate()) return;
  if (selectedId.value != null) {
    await dismiss();
  }
}

async function openAoFromQuery() {
  const raw = route.query.ao;
  const id = typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(id)) return;
  await load();
  const ao = activities.value.find((a) => a.id === id);
  if (!ao) return;
  const parts = utcIsoToLocalParts(ao.start_at);
  armCanvasFollow(parts.date, parts.minutes);
  await select(id);
  await router.replace({ path: "/", query: {} });
}

onMounted(() => {
  void openAoFromQuery();
});

watch(
  () => route.query.ao,
  () => {
    void openAoFromQuery();
  },
);
</script>

<template>
  <div class="home" :class="{ compact }" @contextmenu="onHomeContextMenu">
    <aside class="overview" :class="{ shifting: compact !== requestedCompact, still: effectiveReduce }" :style="sidebarMotion">
      <ActivityJourney />
      <HomeTools ref="controls" v-model:compact="requestedCompact" :class="{ vertical: compact }" />
    </aside>
    <SplitPane keep-info gutter-label="Resize timeline and review">
      <template #main><TimelineView /></template>
      <template #info>
        <PropertyEditor v-if="hasEditor" key="detail" />
        <ReviewView v-else key="review" />
      </template>
    </SplitPane>
  </div>
</template>

<style scoped>
.home {
  width: 100%;
  height: 100%;
  display: grid;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: round(nearest, clamp(224px, 24vw, 336px), var(--grid)) minmax(0, 1fr);
  min-width: 832px;
  min-height: 480px;
  --side-gap: var(--u-2);
  --radius-block: var(--u-2);
  --info-width: clamp(304px, 28.5vw, 432px);
}
.home.compact {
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
.overview > * {
  background: var(--color-surface);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
}
.overview:not(.still) .journey {
  transition:
    opacity var(--info-enter-ms) var(--info-ease),
    translate var(--info-enter-ms) var(--info-ease);
}
.overview.shifting .journey {
  transition-duration: var(--info-leave-ms);
  opacity: 0;
  translate: var(--u-2) 0;
}
.compact .overview.shifting .journey { translate: calc(-1 * var(--u-2)) 0; }
.compact .overview {
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: 56px minmax(0, 1fr);
  gap: var(--u-1);
  padding-inline: var(--u-1);
}
.compact .map-tools { grid-area: 1 / 1; }
.home :deep(.pane-main) { background: var(--color-surface); }
.home :deep(.property-editor) {
  container: editor / inline-size;
  margin: var(--side-gap) var(--side-gap) var(--side-gap) var(--gap);
  height: calc(100% - 2 * var(--side-gap));
  width: calc(100% - var(--side-gap) - var(--gap));
  background: var(--color-surface);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  overflow: hidden;
}
@media (max-width: 1119px), (max-height: 680px) {
  .home { --side-gap: var(--u-1); }
}
</style>
