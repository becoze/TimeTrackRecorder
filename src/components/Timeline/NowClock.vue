<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";

defineProps<{
  viewportY: number;
  visible: boolean;
}>();

const now = ref(new Date());
const colonOn = ref(true);
let tickTimer: ReturnType<typeof setInterval> | null = null;

const hours = computed(() => String(now.value.getHours()).padStart(2, "0"));
const minutes = computed(() => String(now.value.getMinutes()).padStart(2, "0"));
const dateCaption = computed(() =>
  now.value.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
);

function tick() {
  now.value = new Date();
  colonOn.value = !colonOn.value;
}

onMounted(() => {
  tick();
  tickTimer = setInterval(tick, 1000);
});

onUnmounted(() => {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
});
</script>

<template>
  <div
    v-show="visible"
    class="now-clock"
    :style="{ top: `${viewportY}px` }"
    aria-hidden="true"
  >
    <div class="now-clock__time">
      <span class="clock-digits">{{ hours }}</span
      ><span class="clock-colon now-clock__colon" :class="{ on: colonOn }" aria-hidden="true"></span
      ><span class="clock-digits">{{ minutes }}</span>
    </div>
    <div class="now-clock__date">{{ dateCaption }}</div>
  </div>
</template>

<style scoped src="../../styles/shared/clock.css"></style>

<style scoped>
.now-clock {
  position: absolute;
  left: 50%;
  z-index: 1;
  width: 85%;
  max-width: 90%;
  min-width: 80%;
  transform: translate(-50%, -50%);
  pointer-events: none;
  text-align: center;
  font-family: var(--font-sans);
  line-height: 1;
  user-select: none;
  container-type: inline-size;
}

.now-clock__time {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0;
  color: var(--timeline-now-clock);
  font-size: clamp(3.5rem, 28cqi, 12rem);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.02em;
  white-space: nowrap;
}

/* The colon blinks: dim, full when on. */
.now-clock__colon {
  opacity: 0.15;
  transition: none;
}

.now-clock__colon.on {
  opacity: 1;
}

.now-clock__date {
  margin-top: 0.15em;
  color: var(--timeline-now-clock-date);
  font-size: clamp(0.75rem, 4.5cqi, 1.25rem);
  font-weight: 500;
  letter-spacing: 0.04em;
}
</style>
