<script setup lang="ts">
import type { NowMarkOffset } from "../../lib/timeline/nowCluster";
import CountdownClock from "./CountdownClock.vue";
import NowClock from "./NowClock.vue";
import NowMarkBar from "./NowMarkBar.vue";

defineProps<{
  viewportY: number;
  visible: boolean;
  face: { hms: string; topic: string } | null;
  waiting?: boolean;
  busy?: boolean;
}>();

defineEmits<{
  mark: [offsetMinutes: NowMarkOffset];
  doing: [];
}>();

</script>

<template>
  <CountdownClock v-if="face" :hms="face.hms" :waiting="waiting" :topic="face.topic" />
  <NowClock v-else :viewport-y="viewportY" :visible="visible" />
  <NowMarkBar
    :viewport-y="viewportY"
    :visible="visible"
    :busy="busy"
    @mark="$emit('mark', $event)"
    @doing="$emit('doing')"
  />
</template>
