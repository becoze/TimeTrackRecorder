<script setup lang="ts">
import NowClock from "./NowClock.vue";
import NowMarkBar from "./NowMarkBar.vue";
import type { NowMarkOffset } from "../../lib/timeline/nowCluster";

defineProps<{
  viewportY: number;
  visible: boolean;
  busy?: boolean;
}>();

defineEmits<{
  mark: [offsetMinutes: NowMarkOffset];
  doing: [];
}>();
</script>

<template>
  <NowClock :viewport-y="viewportY" :visible="visible" />
  <NowMarkBar
    :viewport-y="viewportY"
    :visible="visible"
    :busy="busy"
    @mark="$emit('mark', $event)"
    @doing="$emit('doing')"
  />
</template>
