<script setup lang="ts">
import ActivityRail from "./ActivityRail.vue";
import type { ActivityRail as Rail } from "../../lib/review/activityRail";

defineProps<{ rail: Rail; hovered: number | null; muted: (id: number) => boolean;
  time: (id: number) => string; duration: (id: number) => string }>();
const emit = defineEmits<{ pick: [id: number, event: MouseEvent]; hover: [id: number | null] }>();
</script>

<template>
  <ActivityRail :rail="rail" :hovered="hovered" :muted="muted">
    <ul class="activity-list">
      <li v-for="part in rail.routes" :key="part.id" :style="{ marginTop: part.before + 'px' }">
        <button class="activity-row" :class="{ dim: muted(part.id), linked: hovered === part.id }"
          @pointerenter="emit('hover', part.id)" @pointerleave="emit('hover', null)" @click="emit('pick', part.id, $event)">
          <span class="activity-main">
            <span class="topic">{{ part.row.topic || "Untitled" }}</span>
            <span class="time-range">{{ time(part.id) }}</span>
          </span>
          <span class="dur">{{ duration(part.id) }}</span>
        </button>
      </li>
    </ul>
  </ActivityRail>
</template>

<style scoped src="../../styles/shared/summary.css"></style>
<style scoped>
.activity-list .activity-row {
  width: 100%;
  text-align: left;
  grid-template-columns: minmax(0, 1fr) auto;
  padding: var(--u-1) 0;
  background: transparent;
  color: inherit;
}
.activity-row:hover { background: var(--color-bg); }
.dim { opacity: 0.32; }
.activity-list .linked { background: var(--color-bg); }

.activity-list {
  list-style: none;
  margin: 0;
  padding: 0 0 0 var(--rail);
}

</style>
