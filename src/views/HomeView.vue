<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import TimelineView from "./TimelineView.vue";
import ReviewView from "./ReviewView.vue";
import PropertyEditor from "../components/Editor/PropertyEditor.vue";
import { useActivities } from "../composables/useActivities";
import { usePlans } from "../composables/usePlans";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { utcIsoToLocalParts } from "../lib/timeline/aoInterval";
import { useReduceMotion } from "../composables/useReduceMotion";
import { useRightClickExit } from "../composables/useRightClickExit";
import {
  infoPaneTransition,
  infoPaneTransitionCssVars,
} from "../lib/motion/infoPaneTransition";
import {
  isHomeTextEditTarget,
  peelCalOrCreate,
} from "../lib/desktop/homeBack";

const MIN_PANE_PX = 300;
const GUTTER_PX = 5;

const route = useRoute();
const router = useRouter();
const { selectedId, dismiss, select, activities, load } = useActivities();
// Home owns the activities and plans loads; the canvas, editor and Review read them.
void load();
void usePlans().load();
const { armCanvasFollow } = useTimelineViewport();
const hasEditor = computed(() => selectedId.value != null);

const { effectiveReduce } = useReduceMotion();
const { rightClickExit } = useRightClickExit();
const infoTransitionName = computed(() =>
  effectiveReduce.value ? undefined : "info-pane",
);
const infoCssVars = infoPaneTransitionCssVars();

const homeRef = ref<HTMLElement | null>(null);
/** null = equal flex halves until first drag */
const leftWidthPx = ref<number | null>(null);
const dragging = ref(false);

function clampLeft(px: number, containerW: number): number {
  const max = containerW - MIN_PANE_PX - GUTTER_PX;
  return Math.max(MIN_PANE_PX, Math.min(max, px));
}

function onGutterPointerDown(e: PointerEvent) {
  const home = homeRef.value;
  if (!home) return;
  e.preventDefault();
  dragging.value = true;
  const rect = home.getBoundingClientRect();
  const pointerId = e.pointerId;
  (e.currentTarget as HTMLElement).setPointerCapture(pointerId);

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
  const home = homeRef.value;
  const left = leftWidthPx.value;
  if (!home || left == null) return;
  leftWidthPx.value = clampLeft(left, home.getBoundingClientRect().width);
}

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
  window.addEventListener("resize", onWindowResize);
  void openAoFromQuery();
});

watch(
  () => route.query.ao,
  () => {
    void openAoFromQuery();
  },
);
onUnmounted(() => {
  window.removeEventListener("resize", onWindowResize);
});

const timelinePaneStyle = computed(() => {
  if (leftWidthPx.value == null) {
    return { flex: "1 1 50%", minWidth: `${MIN_PANE_PX}px` };
  }
  return {
    flex: `0 0 ${leftWidthPx.value}px`,
    width: `${leftWidthPx.value}px`,
    minWidth: `${MIN_PANE_PX}px`,
  };
});
</script>

<template>
  <section
    ref="homeRef"
    class="home"
    :class="{ 'home--dragging': dragging }"
    :style="infoCssVars"
    @contextmenu="onHomeContextMenu"
  >
    <div class="pane pane-timeline" :style="timelinePaneStyle">
      <TimelineView />
    </div>

    <div
      class="gutter"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize timeline and review"
      tabindex="0"
      @pointerdown="onGutterPointerDown"
    />

    <div class="pane pane-info">
      <Transition
        :name="infoTransitionName"
        :mode="infoPaneTransition.vueMode"
      >
        <PropertyEditor v-if="hasEditor" key="detail" class="info-fill" />
        <ReviewView v-else key="review" class="info-fill" />
      </Transition>
    </div>
  </section>
</template>

<style scoped>
.home {
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.home--dragging {
  cursor: col-resize;
  user-select: none;
}

.pane {
  min-width: 0;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}

.pane-timeline {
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
.home--dragging .gutter::after {
  background: var(--color-border);
}

.gutter:focus-visible {
  outline: 2px solid var(--color-text-muted);
  outline-offset: -2px;
}

.info-fill {
  width: 100%;
  height: 100%;
  min-height: 0;
}

/* T07: Review ↔ detail — fade + slight slide from the right */
.info-pane-enter-active {
  transition:
    opacity var(--info-enter-ms) var(--info-ease),
    transform var(--info-enter-ms) var(--info-ease);
}

.info-pane-leave-active {
  transition:
    opacity var(--info-leave-ms) var(--info-ease),
    transform var(--info-leave-ms) var(--info-ease);
}

.info-pane-enter-from {
  opacity: 0;
  transform: translateX(var(--info-travel));
}

.info-pane-leave-to {
  opacity: 0;
  transform: translateX(var(--info-travel));
}

:global(html.reduce-motion) .info-pane-enter-active,
:global(html.reduce-motion) .info-pane-leave-active {
  transition: none !important;
}

:global(html.reduce-motion) .info-pane-enter-from,
:global(html.reduce-motion) .info-pane-leave-to {
  opacity: 1 !important;
  transform: none !important;
}
</style>
