<script setup lang="ts">
// One on/off switch (V3.4 T67 Q23, from the Pomodoro builder's "Last break"): a 40 × 24 drawn track in
// Base, the accent when on, a 16px Paper knob that slides by transform (CP-17). `v-model` the value;
// `label` names it when no visible text does. `small` (32 × 16, a 12px knob) sits inside a 24px row
// with room above and below, as in the Sort rows (T67).
const on = defineModel<boolean>({ required: true });
defineProps<{ label?: string; small?: boolean }>();
</script>

<template>
  <button type="button" class="switch" :class="{ 'switch--small': small }" role="switch" :aria-checked="on" :aria-label="label" :title="label" @click.stop="on = !on">
    <span class="switch-knob" />
  </button>
</template>

<style scoped>
/* A drawn switch: 40 × 24 track, 16px knob inset 4px (its inset is drawing, not spacing). */
.switch {
  flex: none;
  width: calc(var(--unit) * 5);
  height: var(--control-h);
  padding: 4px;
  border: 0;
  border-radius: 999px;
  background: var(--color-bg);
  cursor: pointer;
}

.switch[aria-checked="true"] {
  background: var(--color-accent);
}

.switch-knob {
  display: block;
  width: var(--u-2);
  height: var(--u-2);
  border-radius: 999px;
  background: var(--color-surface);
  transition: transform 120ms ease;
}

.switch[aria-checked="true"] .switch-knob {
  transform: translateX(16px);
}

/* Small: 32 × 16 track, a 12px knob (1.5 units) inset 2px (a quarter unit); it travels the same 16px. */
.switch--small {
  width: var(--u-4);
  height: var(--u-2);
  padding: calc(var(--unit) / 4);
}

.switch--small .switch-knob {
  width: calc(var(--unit) * 1.5);
  height: calc(var(--unit) * 1.5);
}
</style>
