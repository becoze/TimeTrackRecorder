<script setup lang="ts">
// Undo, Redo and the history toggle for one canvas's history (V3.4 T63 Q6, Q11, Q15), on Home's
// toolbar and in the sandbox header. While mounted it owns the keys: Ctrl+Z undoes, Ctrl+Shift+Z and
// Ctrl+Y redo. Text fields keep their own undo, and nothing fires while a pointer is held or a dialog,
// picker or delete confirm is open.
import { computed, onMounted, onUnmounted, ref } from "vue";
import Icon from "../ui/Icon.vue";
import HistoryPanel from "./HistoryPanel.vue";
import { useCanvasHistory } from "../../composables/useCanvasHistory";
import { overlayOwnsKeys } from "../../composables/keyGuard";
import { useReduceMotion } from "../../composables/useReduceMotion";

const props = defineProps<{ historyKey: string }>();

const H = useCanvasHistory();
const { effectiveReduce } = useReduceMotion();
const toggleEl = ref<HTMLButtonElement | null>(null);
let pointerHeld = false;

const state = computed(() => H.summary(props.historyKey));
const open = computed(() => H.panelOpen.has(props.historyKey));
const dot = computed(() => H.unseen.has(props.historyKey));
const undoTitle = computed(() => (state.value.undoName ? `Undo ${state.value.undoName} (Ctrl+Z)` : "Nothing to undo"));
const redoTitle = computed(() => (state.value.redoName ? `Redo ${state.value.redoName} (Ctrl+Shift+Z)` : "Nothing to redo"));

function toggle() {
  H.setPanelOpen(props.historyKey, !open.value);
}

function closePanel() {
  H.setPanelOpen(props.historyKey, false);
  toggleEl.value?.focus();
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || el.closest?.("input, textarea, select") != null);
}

/** A held pointer, or a dialog, an open picker or a delete confirm, owns the keyboard for now (R6). */
function busy(): boolean {
  return pointerHeld || overlayOwnsKeys();
}

function onKeydown(e: KeyboardEvent) {
  if (!e.ctrlKey || e.altKey || e.metaKey) return;
  const undo = e.code === "KeyZ" && !e.shiftKey;
  const redo = e.code === "KeyY" || (e.code === "KeyZ" && e.shiftKey);
  if ((!undo && !redo) || isTyping(e.target) || busy()) return;
  e.preventDefault();
  void (undo ? H.undo(props.historyKey) : H.redo(props.historyKey));
}

const press = () => (pointerHeld = true);
/** A release outside the window sends no pointerup; losing focus or the capture also ends the hold (CHK-3). */
const release = () => (pointerHeld = false);

onMounted(() => {
  window.addEventListener("keydown", onKeydown);
  window.addEventListener("pointerdown", press, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
  window.addEventListener("lostpointercapture", release, true);
  window.addEventListener("blur", release);
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  window.removeEventListener("pointerdown", press, true);
  window.removeEventListener("pointerup", release, true);
  window.removeEventListener("pointercancel", release, true);
  window.removeEventListener("lostpointercapture", release, true);
  window.removeEventListener("blur", release);
});
</script>

<template>
  <div class="history-controls">
    <button
      type="button"
      class="icon-btn"
      :disabled="!state.canUndo"
      :title="undoTitle"
      :aria-label="undoTitle"
      @click="H.undo(historyKey)"
    >
      <Icon name="undo" />
    </button>
    <button
      type="button"
      class="icon-btn"
      :disabled="!state.canRedo"
      :title="redoTitle"
      :aria-label="redoTitle"
      @click="H.redo(historyKey)"
    >
      <Icon name="redo" />
    </button>
    <div class="toggle-wrap">
      <button
        ref="toggleEl"
        type="button"
        class="icon-btn toggle"
        :class="{ 'toggle--on': open, 'toggle--dot': dot }"
        :aria-expanded="open"
        :title="open ? 'Hide undo history' : 'Show undo history'"
        :aria-label="dot ? 'Undo history: something was skipped or failed' : 'Undo history'"
        @click="toggle"
      >
        <Icon name="history" />
      </button>
      <Transition name="hist-pop" :css="!effectiveReduce">
        <HistoryPanel v-if="open" :history-key="historyKey" @close="closePanel" />
      </Transition>
    </div>
  </div>
</template>

<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped>
.history-controls {
  display: flex;
  align-items: center;
  gap: var(--u-1);
}

.icon-btn {
  width: var(--control-h);
  height: var(--control-h);
}

.icon-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.icon-btn:disabled:hover {
  background: var(--color-bg);
}

.toggle-wrap {
  position: relative;
}

/* An icon in an active state is Red (style.md §5): the panel is open. */
.toggle--on {
  color: var(--color-mark);
}

.toggle {
  position: relative;
}

/* The panel pops from the toggle's corner as a toast's tile does (T63 update U-Q1): 85% to full
   size on the tile's spring while fading in; it closes with a fade at half the toast card's time.
   The toast variables are set on the panel itself (HistoryPanel.vue). */
.hist-pop-enter-active {
  transform-origin: top right;
  transition:
    transform var(--toast-tile-ms) var(--toast-tile-ease),
    opacity calc(var(--toast-card-ms) / 2) var(--toast-card-ease);
}

.hist-pop-enter-from {
  opacity: 0;
  transform: scale(var(--toast-tile-from));
}

.hist-pop-leave-active {
  transition: opacity calc(var(--toast-card-ms) / 2) var(--toast-card-ease);
}

.hist-pop-leave-to {
  opacity: 0;
}

/* Something skipped or failed while the panel was closed (Q19): an 8px Red disc. */
.toggle--dot::after {
  content: "";
  position: absolute;
  top: calc(var(--u-1) / -2);
  right: calc(var(--u-1) / -2);
  width: var(--u-1);
  height: var(--u-1);
  border-radius: 50%;
  background: var(--color-mark);
}
</style>
