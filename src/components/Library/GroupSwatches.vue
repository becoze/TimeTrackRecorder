<script setup lang="ts">
import type { InsertableGroup } from "../../composables/useGroupTemplates";

defineProps<{ swatches?: InsertableGroup["swatches"] }>();
</script>

<template>
  <span class="colours" aria-hidden="true">
    <i v-for="(part, index) in swatches" :key="index"
      :style="{ backgroundColor: part.colour, flexGrow: part.duration }" />
  </span>
</template>

<style scoped>
.colours {
  display: flex;
  flex: 0 0 var(--u-3);
  gap: 2px;
  height: var(--u-2);
}
.colours i {
  min-width: 3px;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
</style>
