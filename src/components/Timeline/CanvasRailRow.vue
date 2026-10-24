<script setup lang="ts">
// The timeline row (V3.3 T49): canvas on the left taking the spare width, day rail on the right.
// Home's TimelineView and the group sandbox.
</script>

<template>
  <div class="timeline-pane">
    <div class="timeline-canvas-wrap">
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
}
</style>
