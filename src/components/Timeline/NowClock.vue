<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useActivities } from "../../composables/useActivities";
import { loadLanePrefs } from "../../lib/timeline/canvasKit/lanePrefs";
import { countdownHms } from "../../lib/timeline/planMath";

defineProps<{
  viewportY: number;
  visible: boolean;
}>();

const { activities } = useActivities();
const now = ref(new Date());
const colonOn = ref(true);
let tickTimer: ReturnType<typeof setInterval> | null = null;

const countdown = computed(() => {
  void now.value;
  const lanes = loadLanePrefs("ttr.v21.lanePrefs");
  return countdownHms(activities.value, (id) => {
    const ao = activities.value.find((a) => a.id === id);
    return ao ? lanes.get(ao.uuid) : undefined;
  }, now.value);
});

const hours = computed(() => String(now.value.getHours()).padStart(2, "0"));
const minutes = computed(() => String(now.value.getMinutes()).padStart(2, "0"));
const countdownParts = computed(() =>
  countdown.value ? countdown.value.split(":") : null,
);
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
      <template v-if="countdownParts">
        <span class="now-clock__digits">{{ countdownParts[0] }}</span
        ><span class="now-clock__colon" :class="{ on: colonOn }" aria-hidden="true"></span
        ><span class="now-clock__digits">{{ countdownParts[1] }}</span
        ><span class="now-clock__colon" :class="{ on: colonOn }" aria-hidden="true"></span
        ><span class="now-clock__digits">{{ countdownParts[2] }}</span>
      </template>
      <template v-else>
        <span class="now-clock__digits">{{ hours }}</span
        ><span class="now-clock__colon" :class="{ on: colonOn }" aria-hidden="true"></span
        ><span class="now-clock__digits">{{ minutes }}</span>
      </template>
    </div>
    <div class="now-clock__date">{{ countdownParts ? "left" : dateCaption }}</div>
  </div>
</template>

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

.now-clock__digits {
  display: block;
  height: 1em;
  line-height: 1;
}

/*
 * Geometric colon (human-fixed 2026-08-04): keep span in the HH/MM flex
 * gap, but leave position static so absolute dots use `.now-clock`
 * (position:absolute) as containing block — top:50% = Now-line mid.
 * Font `:` sits low; relative+1em em-box sat off the Now line.
 */
.now-clock__colon {
  --colon-gap: 0.2em;
  position: static;
  display: block;
  flex: 0 0 auto;
  width: 0.2em;
  height: 1em;
  margin: 0 0.04em;
  opacity: 0.15;
  transition: none;
}

.now-clock__colon::before,
.now-clock__colon::after {
  content: "";
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0.11em;
  height: 0.11em;
  border-radius: 50%;
  background: currentColor;
}

.now-clock__colon::before {
  transform: translate(-50%, calc(-50% - var(--colon-gap)));
}

.now-clock__colon::after {
  transform: translate(-50%, calc(-50% + var(--colon-gap)));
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
