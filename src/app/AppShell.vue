<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import HistoryControls from "../components/Timeline/HistoryControls.vue";
import StyleButton from "../components/Timeline/StyleButton.vue";
import ZoomPresetMenu from "../components/Timeline/ZoomPresetMenu.vue";
import { HOME_HISTORY } from "../composables/canvasHistory";
import Icon from "../components/ui/Icon.vue";
import ToastHost from "../components/ui/ToastHost.vue";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { useGroupSandboxCamera } from "../composables/useGroupSandboxCamera";
import { useReduceMotion } from "../composables/useReduceMotion";
import {
  pageTransition,
  pageTransitionCssVars,
} from "../lib/motion/pageTransition";

const route = useRoute();
/** Home hosts Timeline|Review split; zoom + date nav apply there. */
const isHome = computed(() => route.name === "home");
const isSandbox = computed(() => route.name === "library-group-sandbox");
const dateNavEnabled = computed(() => isHome.value);
const fillMain = computed(() => isHome.value || isSandbox.value);

const pageCssVars = pageTransitionCssVars();

const { effectiveReduce, bindOsPreference } = useReduceMotion();

/** Skip Vue transition classes entirely when reduced — content shows immediately. */
const pageTransitionName = computed(() =>
  effectiveReduce.value ? undefined : "page",
);
const pageVueMode = computed(() =>
  effectiveReduce.value ? undefined : pageTransition.vueMode,
);

let unbindOs: (() => void) | null = null;

onMounted(() => {
  unbindOs = bindOsPreference();
});

onUnmounted(() => {
  unbindOs?.();
  unbindOs = null;
});

const {
  focusedDate,
  zoomTarget: homeZoom,
  zoomPresets: homePresets,
  dayPickActive: homeDayPick,
  nudgeZoom: homeNudgeZoom,
  setZoom: homeSetZoom,
  jumpToNow,
} = useTimelineViewport();

const {
  zoomTarget: sandboxZoom,
  zoomPresets: sandboxPresets,
  dayPickActive: sandboxDayPick,
  nudgeZoom: sandboxNudgeZoom,
  setZoom: sandboxSetZoom,
} = useGroupSandboxCamera();

const zoomControlsEnabled = computed(
  () =>
    (isHome.value && !homeDayPick.value) ||
    (isSandbox.value && !sandboxDayPick.value),
);
const showZoomPercent = computed(
  () =>
    (isHome.value && !homeDayPick.value) ||
    (isSandbox.value && !sandboxDayPick.value),
);
/** The zoom a step is going to, shown at once (V3.4 T77 Q5). */
const displayedZoom = computed(() =>
  isSandbox.value ? sandboxZoom.value : homeZoom.value,
);
const zoomPresets = computed(() => (isSandbox.value ? sandboxPresets : homePresets));
const presetsOpen = ref(false);
watch(() => route.name, () => (presetsOpen.value = false));
const dateLabel = computed(() => (isSandbox.value ? "—" : focusedDate.value));

function onZoomOut() {
  if (!zoomControlsEnabled.value) return;
  if (isSandbox.value) sandboxNudgeZoom(-1);
  else homeNudgeZoom(-1);
}

function onZoomIn() {
  if (!zoomControlsEnabled.value) return;
  if (isSandbox.value) sandboxNudgeZoom(1);
  else homeNudgeZoom(1);
}

/** A preset zooms around the centre, on the camera spring (V3.4 T77 Q10, Q11). */
function onZoomPreset(percent: number) {
  presetsOpen.value = false;
  if (!zoomControlsEnabled.value) return;
  if (isSandbox.value) sandboxSetZoom(percent);
  else homeSetZoom(percent);
}
</script>

<template>
  <div class="shell">
    <header class="toolbar" data-grid="slot">
      <div class="toolbar-left">
        <span class="brand">TimeTrackRecorder</span>
        <nav class="nav">
          <RouterLink
            to="/"
            active-class=""
            exact-active-class="active"
          >
            Home
          </RouterLink>
          <RouterLink to="/library" active-class="active">Library</RouterLink>
          <RouterLink to="/settings" active-class="active">Settings</RouterLink>
        </nav>
      </div>

      <div class="toolbar-center">
        <span
          class="date-label"
          :class="{ muted: !dateNavEnabled }"
          :title="dateNavEnabled ? 'Focused date (use day rail Cal for month grid)' : undefined"
        >
          {{ dateLabel }}
        </span>
        <button
          type="button"
          class="btn"
          title="Jump to now"
          :disabled="!dateNavEnabled"
          @click="jumpToNow()"
        >
          Now
        </button>
      </div>

      <div class="toolbar-right">
        <template v-if="isHome">
          <StyleButton kind="sort" :history-key="HOME_HISTORY" />
          <StyleButton kind="curve" :history-key="HOME_HISTORY" />
        </template>
        <HistoryControls v-if="isHome" class="history" :history-key="HOME_HISTORY" />
        <button
          type="button"
          class="btn btn-icon"
          title="Zoom out"
          :disabled="!zoomControlsEnabled"
          @click="onZoomOut"
        >
          <Icon name="minus" />
        </button>
        <div
          v-if="showZoomPercent"
          class="zoom-presets"
          data-zoom-menu
        >
          <button
            type="button"
            class="btn zoom-pct"
            title="Zoom presets"
            aria-haspopup="menu"
            :aria-expanded="presetsOpen"
            :disabled="!zoomControlsEnabled"
            @click="presetsOpen = !presetsOpen"
          >
            {{ Math.round(displayedZoom) }}%
          </button>
          <ZoomPresetMenu
            :open="presetsOpen && zoomControlsEnabled"
            :zoom="displayedZoom"
            :presets="zoomPresets"
            guard="[data-zoom-menu]"
            @pick="onZoomPreset"
            @close="presetsOpen = false"
          />
        </div>
        <span
          v-else
          class="zoom-pct-spacer"
          aria-hidden="true"
        />
        <button
          type="button"
          class="btn btn-icon"
          title="Zoom in"
          :disabled="!zoomControlsEnabled"
          @click="onZoomIn"
        >
          <Icon name="plus" />
        </button>
      </div>
    </header>

    <main
      class="main"
      :class="{ 'main--home': fillMain }"
      :style="pageCssVars"
    >
      <RouterView v-slot="{ Component, route: viewRoute }">
        <Transition
          :name="pageTransitionName"
          :mode="pageVueMode"
          :appear="pageTransition.appear"
        >
          <component
            :is="Component"
            :key="viewRoute.fullPath"
            class="page-view"
          />
        </Transition>
      </RouterView>
    </main>
    <ToastHost />
  </div>
</template>

<style scoped src="../styles/shared/nav.css"></style>

<style scoped>
.shell {
  display: grid;
  grid-template-rows: var(--toolbar-height) minmax(0, 1fr);
  height: 100%;
  background: var(--color-bg);
}

/* The toolbar's slot is 48px; the 8px gap is cut from its bottom (blueprint §3, T25 Q1). */
/* Above the toasts (30), so they slide in and out behind it; under dialogs (50). V3.2 T50 U2. */
.toolbar {
  position: relative;
  z-index: 40;
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--u-2);
  margin-bottom: var(--gap);
  padding: 0 var(--pad);
  background: var(--color-surface);
}

.toolbar-left,
.toolbar-right {
  display: flex;
  align-items: center;
  gap: var(--u-1);
}

.toolbar-right {
  justify-content: flex-end;
}

/* Undo, Redo and the history toggle, a group apart from zoom (V3.4 T63 Q11). */
.history {
  margin-right: var(--u-1);
}

.toolbar-center {
  display: flex;
  align-items: center;
  gap: var(--u-1);
}

.brand {
  font-weight: 700;
  margin-right: var(--u-1);
}

.nav a.active {
  font-weight: 700;
}

.btn {
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: var(--radius-control);
  height: var(--control-h);
  padding: 0 var(--u-1);
  cursor: pointer;
  font: inherit;
  corner-shape: var(--corner-shape);
}


/* Icon-only buttons are squares (T24 corners Q5), as tall as the toolbar's other buttons:
   4px padding top and bottom around the 16px line. A flex item can't take aspect-ratio here. */
.btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.date-label {
  min-width: 7.5rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: var(--color-text);
  padding: 0 var(--u-1);
}

.date-label.muted {
  color: var(--color-text-muted);
  font-weight: 400;
}

.zoom-presets {
  position: relative;
  flex: none;
}

.zoom-pct {
  min-width: 3.5rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
  font-size: var(--size-body);
}

.zoom-pct-spacer {
  display: inline-block;
  min-width: 3.5rem;
}

.main {
  position: relative;
  min-height: 0;
  overflow: auto;
  background: var(--color-bg);
}

.main--home {
  overflow: hidden;
}

.page-view {
  width: 100%;
  height: 100%;
  min-height: 0;
}

/* T12: shared route enter/leave — knobs in lib/motion/pageTransition.ts */
.page-enter-active {
  transition:
    opacity var(--page-enter-ms) var(--page-ease),
    transform var(--page-enter-ms) var(--page-ease);
}

.page-leave-active {
  transition: opacity var(--page-leave-ms) var(--page-ease);
}

.page-enter-from {
  opacity: 0;
  transform: translateY(var(--page-enter-travel));
}

.page-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .page-enter-active,
  .page-leave-active {
    transition: none !important;
  }

  .page-enter-from,
  .page-leave-to {
    opacity: 1 !important;
    transform: none !important;
  }
}
</style>
