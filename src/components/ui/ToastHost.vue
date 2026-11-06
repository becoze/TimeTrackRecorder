<script setup lang="ts">
// The one toast stack (V3.2 T50, contract CP-13), mounted once in AppShell: top centre, under the
// toolbar, on the grid. Messages come from useToasts(); this file owns placement, look and motion.
import Icon from "./Icon.vue";
import type { IconName } from "./iconSet";
import { TOAST_KINDS, useToasts, type ToastKind } from "../../composables/useToasts";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { toastMotionCssVars } from "../../lib/motion/toastMotion";

/** How each kind looks: its glyph (the tile's colour is the `toast__tile--<kind>` rule below). */
const LOOK: Record<ToastKind, { icon: IconName }> = {
  error: { icon: "alert" },
  info: { icon: "info" },
  success: { icon: "success" },
};

const { toasts, dismiss, setPointerOn, setFocusInside } = useToasts();
// The Settings switch or the OS setting (T50 CHK-4).
const { effectiveReduce } = useReduceMotion();
const motionVars = toastMotionCssVars();

/** Focus moving between toasts stays inside; leaving the stack (or a removed button) ends it. */
function onFocusOut(e: FocusEvent) {
  const host = e.currentTarget as HTMLElement;
  if (!host.contains(e.relatedTarget as Node | null)) setFocusInside(false);
}

/** A leaving toast keeps its place while it fades, so the others can glide up behind it. */
function holdPlace(el: Element) {
  const box = el as HTMLElement;
  box.style.top = `${box.offsetTop}px`;
  box.style.width = `${box.offsetWidth}px`;
}
</script>

<template>
  <!-- Info and success are read out politely by this live region; an error interrupts (role alert). -->
  <div
    class="toast-host"
    :class="{ 'is-reduced': effectiveReduce }"
    :style="motionVars"
    aria-live="polite"
    @focusin="setFocusInside(true)"
    @focusout="onFocusOut"
  >
    <TransitionGroup name="toast" :css="!effectiveReduce" @before-leave="holdPlace">
      <div
        v-for="t in toasts"
        :key="t.id"
        class="toast surface-float"
        :style="{ zIndex: t.order }"
        :role="TOAST_KINDS[t.kind].announce === 'alert' ? 'alert' : undefined"
        @pointerenter="setPointerOn(t.id)"
        @pointerleave="setPointerOn(null)"
      >
        <span class="toast__tile" :class="`toast__tile--${t.kind}`">
          <Icon class="toast__glyph" :name="LOOK[t.kind].icon" />
        </span>
        <div class="toast__text">
          <p class="toast__title">{{ t.title }}</p>
          <p v-if="t.description" class="toast__desc">{{ t.description }}</p>
        </div>
        <button type="button" class="toast__close" aria-label="Close" title="Close" @click="dismiss(t.id)">
          <Icon name="close" />
        </button>
      </div>
    </TransitionGroup>
  </div>
</template>

<style scoped>
/* 24 squares wide (384px), centred with its left edge on a 16px line, its top on the line after the toolbar. */
.toast-host {
  --toast-w: calc(var(--grid) * 24);
  position: fixed;
  top: var(--toolbar-height);
  left: round(down, calc(50vw - var(--toast-w) / 2), var(--grid));
  /* Under the toolbar (40), so a toast slides in and out behind it; under dialogs (50). T50 U2. */
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: var(--gap);
  width: var(--toast-w);
  pointer-events: none;
}

/* One line, or a title over one line: 48px (the 1px edge comes out of the padding). */
.toast {
  position: relative;
  /* Each toast's own z-index, from its order, keeps it inside this stack's layer. */
  display: flex;
  align-items: center;
  gap: var(--u-1);
  padding: calc(var(--u-1) - 1px);
  pointer-events: auto;
}

.toast__tile {
  flex: none;
  display: grid;
  place-items: center;
  width: var(--u-4);
  height: var(--u-4);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: var(--color-text);
  color: var(--color-on-accent);
  --pop-from: var(--toast-tile-from);
  animation: toast-pop var(--toast-tile-ms) var(--toast-tile-ease) var(--toast-tile-delay) both;
}

/* The glyph pops in after its tile, on a springier curve (rare-ui's two-stage icon). */
.toast__glyph {
  --pop-from: var(--toast-glyph-from);
  animation: toast-pop var(--toast-glyph-ms) var(--toast-glyph-ease) var(--toast-glyph-delay) both;
}

/* Red means careful: only errors (blueprint §5). */
.toast__tile--error {
  background: var(--color-danger);
  color: var(--color-on-red);
}

.toast__text {
  flex: 1;
  min-width: 0;
}

.toast__title,
.toast__desc {
  margin: 0;
  font-size: var(--size-body);
  line-height: var(--lh-body);
  overflow-wrap: anywhere;
}

.toast__title {
  font-weight: 700;
  color: var(--color-text);
}

.toast__desc {
  color: var(--color-text-muted);
}

.toast__close {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: var(--control-h);
  height: var(--control-h);
  padding: 0;
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  cursor: pointer;
}

.toast__close:hover {
  background: var(--color-border);
}

/* The card (sonner's motion): in from one card-height above, out one card-height up; the rest glide. */
.toast-enter-active,
.toast-leave-active,
.toast-move {
  transition:
    opacity var(--toast-card-ms) var(--toast-card-ease),
    transform var(--toast-card-ms) var(--toast-card-ease);
}

.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translateY(-100%);
}

.toast-leave-active {
  position: absolute;
}

.is-reduced .toast__tile,
.is-reduced .toast__glyph {
  animation: none;
}

@keyframes toast-pop {
  from {
    opacity: 0;
    transform: scale(var(--pop-from));
  }
}
</style>
