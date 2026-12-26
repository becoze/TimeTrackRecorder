<script setup lang="ts">
import { computed, onMounted, onUnmounted } from "vue";
import { useRoute } from "vue-router";
import PanelHandle from "../components/ui/PanelHandle.vue";
import ToastHost from "../components/ui/ToastHost.vue";
import { useTimelineViewport } from "../composables/useTimelineViewport";
import { useReduceMotion } from "../composables/useReduceMotion";
import {
  pageTransition,
  pageTransitionCssVars,
} from "../lib/motion/pageTransition";

const route = useRoute();
/** Home hosts Timeline|Review split; zoom + date nav apply there. */
const isHome = computed(() => route.name === "home");
const isSandbox = computed(() => route.name === "library-group-sandbox");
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

const { focusedDate, jumpToNow } = useTimelineViewport();
</script>

<template>
  <div class="shell" :class="{ 'on-home': isHome, 'on-sandbox': isSandbox }" :data-still="effectiveReduce || undefined">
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
          <RouterLink to="/library" active-class="active" :class="{ active: isSandbox }">Library</RouterLink>
          <RouterLink to="/settings" active-class="active">Settings</RouterLink>
        </nav>
      </div>

      <div v-if="isHome" class="toolbar-center">
        <span
          class="date-label"
          title="Open the calendar from the clock date or the month on the day rail"
        >
          {{ focusedDate }}
        </span>
        <button
          type="button"
          class="btn"
          title="Jump to now"
          @click="jumpToNow()"
        >
          Now
        </button>
      </div>

      <div id="toolbar-context"></div>
      <div id="toolbar-actions"></div>
    </header>

    <main
      class="main"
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
    <PanelHandle />
    <ToastHost />
  </div>
</template>

<style scoped src="../styles/shared/nav.css"></style>

<style scoped src="../styles/shared/toolbar-button.css"></style>
<style scoped>
.shell {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: var(--toolbar-height) minmax(0, 1fr);
  height: 100%;
  background: var(--color-bg);
}

/* Above the toasts (30), so they slide in and out behind it; under dialogs (50). V3.2 T50 U2. */
.toolbar {
  position: relative;
  z-index: 40;
  display: grid;
  grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
  align-items: center;
  gap: var(--u-2);
  border-bottom: 1px solid var(--color-border);
  padding: 0 var(--pad);
  background: var(--color-surface);
}

.toolbar-left,
#toolbar-actions {
  display: flex;
  align-items: center;
  gap: var(--u-1);
}

.on-home #toolbar-context, .shell:not(.on-sandbox) #toolbar-actions, #toolbar-context:empty, #toolbar-actions:empty { display: none; }
#toolbar-context { grid-column: 2; min-width: 0; }
#toolbar-actions {
  grid-column: 3;
  justify-content: flex-end;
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

.toolbar .nav a { min-width: 64px; text-align: center; }
.toolbar .nav a:last-child { min-width: 72px; }
.nav a.active {
  font-weight: 700;
}

.date-label {
  min-width: 7.5rem;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  color: var(--color-text);
  padding: 0 var(--u-1);
}

@media (max-width: 980px) {
  .brand { display: none; }
}
@media (max-width: 720px) {
  .toolbar { column-gap: var(--gap); padding-inline: var(--gap); }
  .nav { gap: 0; }
}

.main {
  --radius-block: var(--u-2);
  min-width: 0;
  position: relative;
  min-height: 0;
  overflow: auto;
  background: var(--color-bg);
}

.btn:hover { background: var(--color-border); }

.page-view {
  width: 100%;
  height: 100%;
  min-height: 0;
}

/* T12: shared route enter/leave — knobs in lib/motion/pageTransition.ts */
.page-enter-active {
  transition: opacity var(--page-enter-ms) var(--page-ease);
}

.page-leave-active {
  transition: opacity var(--page-leave-ms) var(--page-ease);
}

.page-enter-from {
  opacity: 0;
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
