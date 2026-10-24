<script setup lang="ts">
import TimelineCanvas from "../components/Timeline/TimelineCanvas.vue";
import HomeDayRail from "../components/Timeline/HomeDayRail.vue";
import CanvasRailRow from "../components/Timeline/CanvasRailRow.vue";
</script>

<template>
  <section class="timeline-view">
    <CanvasRailRow>
      <template #canvas><TimelineCanvas /></template>
      <template #rail><HomeDayRail /></template>
    </CanvasRailRow>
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
</style>
