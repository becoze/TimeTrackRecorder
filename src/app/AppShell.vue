<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from "vue";
import { useRoute } from "vue-router";
import { getDbPath } from "../lib/db/client";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { useGroupSandboxCamera } from "../composables/useGroupSandboxCamera";
import { useReduceMotion } from "../composables/useReduceMotion";
import {
  pageTransition,
  pageTransitionCssVars,
} from "../lib/motion/pageTransition";

const route = useRoute();
const dbPath = computed(() => getDbPath() ?? "not connected");
/** Home hosts Timeline|Review split; zoom + date nav apply there. */
const isHome = computed(() => route.name === "home");
const isSandbox = computed(() => route.name === "library-group-sandbox");
const dateNavEnabled = computed(() => isHome.value);
const fillMain = computed(() => isHome.value || isSandbox.value);

const pageCssVars = pageTransitionCssVars();

const { effectiveReduce, load: loadReduceMotion, bindOsPreference } =
  useReduceMotion();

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
  void loadReduceMotion();
});

onUnmounted(() => {
  unbindOs?.();
  unbindOs = null;
});

watch(
  effectiveReduce,
  (on) => {
    document.documentElement.classList.toggle("reduce-motion", on);
  },
  { immediate: true },
);

const {
  focusedDate,
  zoomPercent: homeZoom,
  dayPickActive: homeDayPick,
  nudgeZoom: homeNudgeZoom,
  setZoom: homeSetZoom,
  jumpToNow,
} = useTimelineViewport();

const {
  zoomPercent: sandboxZoom,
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
const displayedZoom = computed(() =>
  isSandbox.value ? sandboxZoom.value : homeZoom.value,
);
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

function onZoomReset() {
  if (!zoomControlsEnabled.value) return;
  if (isSandbox.value) sandboxSetZoom(100);
  else homeSetZoom(100);
}
</script>

<template>
  <div class="shell">
    <header class="toolbar">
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
        <button
          type="button"
          class="btn"
          title="Zoom out"
          :disabled="!zoomControlsEnabled"
          @click="onZoomOut"
        >
          −
        </button>
        <button
          v-if="showZoomPercent"
          type="button"
          class="btn zoom-pct"
          title="Reset zoom to 100%"
          :disabled="!zoomControlsEnabled"
          @click="onZoomReset"
        >
          {{ Math.round(displayedZoom) }}%
        </button>
        <span
          v-else
          class="zoom-pct-spacer"
          aria-hidden="true"
        />
        <button
          type="button"
          class="btn"
          title="Zoom in"
          :disabled="!zoomControlsEnabled"
          @click="onZoomIn"
        >
          +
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

    <footer class="status">
      <span>DB connected</span>
      <span class="status-path" :title="dbPath">{{ dbPath }}</span>
    </footer>
  </div>
</template>

<style scoped>
.shell {
  display: grid;
  grid-template-rows: var(--toolbar-height) 1fr var(--status-height);
  height: 100%;
}

.toolbar {
  display: grid;
  grid-template-columns: 1fr auto 1fr;
  align-items: center;
  gap: var(--space-3);
  padding: 0 var(--space-4);
  background: var(--color-surface);
  border-bottom: 1px solid var(--color-border);
}

.toolbar-left,
.toolbar-right {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.toolbar-right {
  justify-content: flex-end;
}

.toolbar-center {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.brand {
  font-weight: 600;
  margin-right: var(--space-2);
}

.nav {
  display: flex;
  gap: var(--space-2);
}

.nav a {
  color: var(--color-text-muted);
  text-decoration: none;
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius-sm);
}

.nav a.active {
  color: var(--color-text);
  background: var(--color-bg);
  font-weight: 600;
}

.btn {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: var(--space-1) var(--space-2);
  cursor: pointer;
  font: inherit;
}

.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.date-label {
  min-width: 7.5rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
  color: var(--color-text);
  padding: var(--space-1) var(--space-2);
}

.date-label.muted {
  color: var(--color-text-muted);
  font-weight: 500;
}

.zoom-pct {
  min-width: 3.25rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
  font-size: 0.9rem;
}

.zoom-pct-spacer {
  display: inline-block;
  min-width: 3.25rem;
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

/* T13: Settings “Reduce motion” (class set on <html>). */
:global(html.reduce-motion) .page-enter-active,
:global(html.reduce-motion) .page-leave-active {
  transition: none !important;
}

:global(html.reduce-motion) .page-enter-from,
:global(html.reduce-motion) .page-leave-to {
  opacity: 1 !important;
  transform: none !important;
}

.status {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 0 var(--space-4);
  border-top: 1px solid var(--color-border);
  background: var(--color-surface);
  font-size: 0.8rem;
  color: var(--color-text-muted);
}

.status-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
