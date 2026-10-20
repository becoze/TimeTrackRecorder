<script setup lang="ts">
import TimelineCanvas from "../components/Timeline/TimelineCanvas.vue";
import HomeDayRail from "../components/Timeline/HomeDayRail.vue";
</script>

<template>
  <section class="timeline-view">
    <div class="timeline-pane">
      <div class="timeline-canvas-wrap">
        <TimelineCanvas />
      </div>
      <HomeDayRail />
    </div>
  </section>
</template>

<style scoped>
.timeline-view {
  width: 100%;
  height: 100%;
  min-height: 0;
  display: flex;
  flex-direction: row;
}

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
