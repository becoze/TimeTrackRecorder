<script setup lang="ts">
// The timeline row (V3.3 T49): canvas on the left taking the spare width, day rail on the right.
// Home's TimelineView and the group sandbox. On the grid (V3.2 T25 Q1): the canvas slot's 8px gap
// is cut from its right; the rail's gap is the split pane's gutter.
</script>

<template>
  <div class="timeline-pane">
    <div class="timeline-canvas-wrap" data-grid="slot">
      <slot name="canvas" />
    </div>
    <slot name="rail" />
  </div>
</template>

<style scoped>
.timeline-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: row;
}

.timeline-canvas-wrap {
  flex: 1;
  min-width: 0;
  min-height: 0;
  margin-right: var(--gap);
}

/* On Home the map and the date stations share one uninterrupted surface. */
.timeline-canvas-wrap:has(+ .day-rail--dates) {
  margin-right: 0;
}
</style>
