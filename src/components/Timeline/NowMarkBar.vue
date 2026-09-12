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

const OFFSETS: { offset: NowMarkOffset; label: string; primary?: boolean }[] = [
  { offset: -15, label: "−15" },
  { offset: -10, label: "−10" },
  { offset: -5, label: "−5" },
  { offset: 0, label: "+NOW", primary: true },
  { offset: 5, label: "+5" },
  { offset: 10, label: "+10" },
];

function onMark(offset: NowMarkOffset, e: MouseEvent) {
  e.preventDefault();
  e.stopPropagation();
  if (props.busy) return;
  emit("mark", offset);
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
      v-for="item in OFFSETS"
      :key="item.offset"
      type="button"
      class="now-mark-bar__btn"
      :class="{ primary: item.primary }"
      :disabled="busy"
      :title="
        item.offset === 0
          ? 'Mark a dot at now'
          : item.offset < 0
            ? `Mark a dot ${Math.abs(item.offset)} min before now`
            : `Mark a dot ${item.offset} min after now`
      "
      @pointerdown.stop
      @click="onMark(item.offset, $event)"
    >
      {{ item.label }}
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
  font: 600 11px/1.2 var(--font-sans);
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.01em;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 1px 2px rgba(26, 29, 36, 0.06);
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
  color: #ffffff;
}

.now-mark-bar__btn.primary:hover:not(:disabled) {
  filter: brightness(0.95);
  color: #ffffff;
  border-color: var(--timeline-now);
}

.now-mark-bar__btn.doing {
  color: var(--color-text);
  font-weight: 700;
}
</style>
