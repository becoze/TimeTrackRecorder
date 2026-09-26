<script setup lang="ts">
import { AXIS_WIDTH } from "../../lib/timeline/canvasKit/metrics";

defineProps<{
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
    <p class="countdown__topic">doing "{{ topic }}"</p>
    <div class="countdown__time">
      <template v-for="(part, i) in hms.split(':')" :key="i">
        <span v-if="i > 0" class="countdown__colon" aria-hidden="true"></span>
        <span class="countdown__digits">{{ part }}</span>
      </template>
    </div>
  </div>
</template>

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
  padding: 0 12px;
  font-size: clamp(0.85rem, 3.2cqi, 1.15rem);
  font-weight: 600;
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
  font-size: clamp(6rem, 12cqi, 5.5rem);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.countdown__digits {
  display: block;
  height: 1em;
  line-height: 1;
}

.countdown__colon {
  position: relative;
  display: block;
  flex: 0 0 auto;
  width: 0.2em;
  height: 1em;
  margin: 0 0.04em;
}

.countdown__colon::before,
.countdown__colon::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0.11em;
  height: 0.11em;
  border-radius: 50%;
  background: currentColor;
}

.countdown__colon::before {
  transform: translate(-50%, calc(-50% - 0.2em));
}

.countdown__colon::after {
  transform: translate(-50%, calc(-50% + 0.2em));
}
</style>
