<script setup lang="ts" generic="T extends string">
// One two-way segment toggle (V3.3 T44): the Draw / Precision create method in Settings and in
// the sandbox header. Each host sets its own size (padding, font size) and hover.
defineProps<{
  modelValue: T;
  options: { value: T; label: string }[];
  /** Accessible name of the radio group. */
  label: string;
}>();

const emit = defineEmits<{ "update:modelValue": [value: T] }>();
</script>

<template>
  <div class="segment" role="radiogroup" :aria-label="label">
    <button
      v-for="option in options"
      :key="option.value"
      type="button"
      class="segment-btn"
      role="radio"
      :aria-checked="modelValue === option.value"
      :class="{ active: modelValue === option.value }"
      @click="emit('update:modelValue', option.value)"
    >
      {{ option.label }}
    </button>
  </div>
</template>

<style scoped>
.segment {
  display: grid;
  grid-template-columns: 1fr 1fr;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--color-bg);
}

.segment-btn {
  border: none;
  background: transparent;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
  color: var(--color-text-muted);
}

.segment-btn + .segment-btn {
  border-left: 1px solid var(--color-border);
}

.segment-btn.active {
  background: var(--color-accent);
  color: #fff;
}
</style>
