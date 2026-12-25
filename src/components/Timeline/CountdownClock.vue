<script setup lang="ts">
import { AXIS_WIDTH } from "../../lib/timeline/canvasKit/metrics";

defineProps<{
  waiting?: boolean;
  hms: string;
  topic: string;
}>();
</script>

<template>
  <div
    class="countdown"
    :style="{ left: `${AXIS_WIDTH}px` }"
    aria-hidden="true"
  >
    <p class="countdown__topic">{{ waiting ? topic : 'doing "' + topic + '"' }}</p>
    <div class="countdown__time">
      <template v-for="(part, i) in hms.split(':')" :key="i">
        <span v-if="i > 0" class="clock-colon" aria-hidden="true"></span>
        <span class="clock-digits">{{ part }}</span>
      </template>
    </div>
  </div>
</template>

<style scoped src="../../styles/shared/clock.css"></style>

<style scoped>
.countdown {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.2em;
  overflow: hidden;
  pointer-events: none;
  text-align: center;
  font-family: var(--font-sans);
  line-height: 1;
  user-select: none;
  container-type: inline-size;
  color: var(--timeline-now-clock);
}

.countdown__topic {
  margin: 0;
  max-width: 100%;
  padding: 0 var(--u-1);
  font-size: var(--size-body);
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.countdown__time {
  display: flex;
  align-items: center;
  justify-content: center;
  max-width: 100%;
  font-size: var(--size-countdown);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  white-space: nowrap;
}
</style>
