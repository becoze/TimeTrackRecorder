<script setup lang="ts">
import type { NowMarkOffset } from "../../lib/timeline/nowCluster";

const props = defineProps<{
  viewportY: number;
  visible: boolean;
  busy?: boolean;
}>();

const emit = defineEmits<{
  mark: [offsetMinutes: NowMarkOffset];
  doing: [];
}>();

function onNow(e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  if (props.busy) return;
  emit("mark", 0);
}
</script>

<template>
  <div
    v-show="visible"
    class="now-mark-bar"
    :style="{ top: `${viewportY}px` }"
    role="toolbar"
    aria-label="Mark time relative to now"
  >
    <button
      type="button"
      class="now-mark-bar__btn primary"
      :disabled="busy"
      title="Mark a dot at now"
      @pointerdown.stop
      @click="onNow"
    >
      +NOW
    </button>
    <button
      type="button"
      class="now-mark-bar__btn doing"
      :disabled="busy"
      title="Start a Doing from now"
      @pointerdown.stop
      @click="
        (e: MouseEvent) => {
          e.preventDefault();
          e.stopPropagation();
          if (!busy) emit('doing');
        }
      "
    >
      Doing
    </button>
  </div>
</template>

<style scoped>
.now-mark-bar {
  position: absolute;
  right: var(--u-1);
  z-index: 2;
  display: flex;
  align-items: center;
  gap: var(--u-1);
  transform: translateY(-50%);
  pointer-events: auto;
  font-family: var(--font-sans);
  user-select: none;
}

.now-mark-bar__btn {
  margin: 0;
  padding: 0 var(--u-1);
  border-radius: var(--radius-control);
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
  cursor: pointer;
  white-space: nowrap;
  font-family: var(--font-sans);
  font-size: var(--size-label);
  font-weight: 700;
  line-height: 1.2;
  corner-shape: var(--corner-shape);
}

.now-mark-bar__btn:hover:not(:disabled) {
  color: var(--color-text);
  background: var(--color-border);
}

.now-mark-bar__btn:active:not(:disabled) {
  transform: translateY(0.5px);
}

.now-mark-bar__btn.primary {
  background: var(--timeline-now);
  color: var(--color-on-red);
}

.now-mark-bar__btn.primary:hover:not(:disabled) {
  opacity: 0.85;
  color: var(--color-on-red);
  background: var(--timeline-now);
}

.now-mark-bar__btn.doing {
  color: var(--color-text);
  font-weight: 700;
}
</style>
