<script setup lang="ts">
// The join picker's bubble (V3.4 T65 Q16, Q105; T64 Q23; contract CP-32): a floating card where the
// ghost Line was pressed, naming the partner's station, its time and how far the clicked station
// moves; an Ink tick joins, a Grey cross closes. The canvas keeps the focus, so its keys go on working.
import Icon from "../ui/Icon.vue";
import type { StationKey } from "../../lib/timeline/stationMoves";

defineProps<{
  view: { x: number; y: number; topic: string; station: StationKey; time: string; amount: string } | null;
}>();

const emit = defineEmits<{ tick: []; cancel: [] }>();

const ROLE: Record<StationKey, string> = { start: "start", end: "end", dot: "Dot" };
</script>

<template>
  <div
    v-if="view"
    class="join-bubble surface-float"
    role="group"
    aria-label="Join"
    :style="{ transform: `translate(${view.x}px, ${view.y}px)` }"
  >
    <span class="join-bubble__text">
      Join with <b>{{ view.topic }}</b>’s {{ ROLE[view.station] }} {{ view.time }}
      <span class="join-bubble__amount">{{ view.amount }}</span>
    </span>
    <button
      type="button"
      tabindex="-1"
      class="join-bubble__btn join-bubble__btn--tick"
      aria-label="Join"
      title="Join"
      @pointerdown.prevent
      @click="emit('tick')"
    >
      <Icon name="success" />
    </button>
    <button
      type="button"
      tabindex="-1"
      class="join-bubble__btn"
      aria-label="Close"
      title="Close"
      @pointerdown.prevent
      @click="emit('cancel')"
    >
      <Icon name="close" />
    </button>
  </div>
</template>

<style scoped>
/* Beside the press, clear of the ghost: a Line's width right and above it. */
.join-bubble {
  position: absolute;
  left: var(--u-2);
  top: calc(var(--u-4) * -1);
  display: flex;
  align-items: center;
  gap: var(--u-1);
  padding: 0 var(--u-1);
  height: var(--u-4);
  font-size: var(--size-body);
  line-height: var(--lh-body);
  white-space: nowrap;
  pointer-events: auto;
}

.join-bubble__amount {
  color: var(--color-text-muted);
}

.join-bubble__btn {
  display: grid;
  place-items: center;
  width: var(--control-h);
  height: var(--control-h);
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
}

.join-bubble__btn--tick {
  color: var(--color-text);
}

.join-bubble__btn:hover {
  background: var(--color-bg);
}

.join-bubble__btn:active {
  background: var(--color-border);
}
</style>
