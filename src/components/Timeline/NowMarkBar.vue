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
  right: 10px;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 4px;
  transform: translateY(-50%);
  pointer-events: auto;
  font-family: var(--font-sans);
  user-select: none;
}

.now-mark-bar__btn {
  margin: 0;
  padding: 2px 7px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 1px 2px rgba(26, 29, 36, 0.06);
  font-family: var(--font-sans);
  font-size: var(--size-label);
  font-weight: 700;
  line-height: 1.2;
}

.now-mark-bar__btn:hover:not(:disabled) {
  color: var(--color-text);
  border-color: var(--color-text-muted);
}

.now-mark-bar__btn:active:not(:disabled) {
  transform: translateY(0.5px);
}

.now-mark-bar__btn.primary {
  background: var(--timeline-now);
  border-color: var(--timeline-now);
  color: var(--color-on-red);
}

.now-mark-bar__btn.primary:hover:not(:disabled) {
  opacity: 0.85;
  color: var(--color-on-red);
  border-color: var(--timeline-now);
}

.now-mark-bar__btn.doing {
  color: var(--color-text);
  font-weight: 700;
}
</style>
