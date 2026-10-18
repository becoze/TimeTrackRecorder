<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useActivities } from "../../composables/useActivities";
import { HOME_LANES_KEY, loadLanePrefs } from "../../lib/timeline/canvasKit/lanePrefs";
import { countdownFace } from "../../lib/timeline/planMath";
import type { NowMarkOffset } from "../../lib/timeline/nowCluster";
import CountdownClock from "./CountdownClock.vue";
import NowClock from "./NowClock.vue";
import NowMarkBar from "./NowMarkBar.vue";

defineProps<{
  viewportY: number;
  visible: boolean;
  busy?: boolean;
}>();

defineEmits<{
  mark: [offsetMinutes: NowMarkOffset];
  doing: [];
}>();

const { activities } = useActivities();
const now = ref(new Date());
let tickTimer: ReturnType<typeof setInterval> | null = null;

const face = computed(() => {
  void now.value;
  const lanes = loadLanePrefs(HOME_LANES_KEY);
  return countdownFace(activities.value, (id) => {
    const ao = activities.value.find((a) => a.id === id);
    return ao ? lanes.get(ao.uuid) : undefined;
  }, now.value);
});

onMounted(() => {
  now.value = new Date();
  tickTimer = setInterval(() => {
    now.value = new Date();
  }, 1000);
});

onUnmounted(() => {
  if (tickTimer) clearInterval(tickTimer);
  tickTimer = null;
});
</script>

<template>
  <CountdownClock v-if="face" :hms="face.hms" :topic="face.topic" />
  <NowClock v-else :viewport-y="viewportY" :visible="visible" />
  <NowMarkBar
    :viewport-y="viewportY"
    :visible="visible"
    :busy="busy"
    @mark="$emit('mark', $event)"
    @doing="$emit('doing')"
  />
</template>
