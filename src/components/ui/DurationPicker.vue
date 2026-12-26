<script setup lang="ts">
import TimePicker from "./TimePicker.vue";

defineProps<{ minutes: number | null; label: string; allowZero?: boolean; nullable?: boolean; station?: boolean }>();
defineEmits<{ change: [value: number]; clear: [] }>();
</script>

<template>
  <div class="duration-picker">
    <TimePicker elapsed :model-value="minutes == null ? null : String(minutes)" :label="label"
      :allow-zero="allowZero" :nullable="nullable" :look="station ? 'station' : 'field'"
      @update:model-value="$emit('change', Number($event))" />
    <button v-if="nullable && minutes != null" type="button" class="btn" @click="$emit('clear')">Clear</button>
  </div>
</template>

<style scoped src="../../styles/shared/actions.css"></style>
<style scoped>
.duration-picker { min-width: 0; display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap); }
.duration-picker > :deep(.picker) { flex: 1 1 176px; }
</style>
