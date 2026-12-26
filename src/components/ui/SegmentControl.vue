<script setup lang="ts" generic="T extends string | number">
// One segment toggle (V3.3 T44): the Draw / Precision create method in Settings and in
// the sandbox header — one look everywhere (T44 decision E3: compact size, hover on the unselected).
// A value that is none of the options (the gap limit's box, V3.4 T80) fades them.
defineProps<{
  modelValue: T;
  options: { value: T; label: string }[];
  /** Accessible name of the radio group. */
  label: string;
}>();

const emit = defineEmits<{ "update:modelValue": [value: T] }>();
</script>

<template>
  <div class="segment" :class="{ faded: !options.some((o) => o.value === modelValue) }" role="radiogroup" :aria-label="label">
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
  grid-auto-flow: column;
  grid-auto-columns: 1fr;
  border-radius: var(--radius-control);
  padding: 2px;
  gap: 2px;
  background: var(--color-bg);
  corner-shape: var(--corner-shape);
}

.segment.faded:not(:hover, :focus-within) {
  opacity: 0.55;
}

.segment-btn {
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  border: none;
  background: transparent;
  min-height: var(--u-4);
  padding: 0 var(--u-1);
  font: inherit;
  font-size: var(--size-body);
  font-weight: 700;
  cursor: pointer;
  color: var(--color-text-muted);
}



.segment-btn.active {
  background: var(--color-surface);
  color: var(--color-text);
}

.segment-btn:hover:not(.active) {
  background: var(--color-border);
  color: var(--color-text);
}
</style>
