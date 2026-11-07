<script setup lang="ts">
// The field pickers' frame (V3.4 T53 Q12; TimePicker, DatePicker): the named group, the box that
// grows open and the field row with its backdrop. Each picker fills the row (default slot) and
// what the box grows into (`below`); its geometry comes in as --box-top, --box-height and --row-top
// on the root.
import { ref } from "vue";

defineProps<{
  label: string;
  /** Lift the box over its neighbours while it is grown. */
  raised: boolean;
  /** Grey value (empty or disabled). */
  muted: boolean;
}>();

const root = ref<HTMLElement | null>(null);
defineExpose({ root });
</script>

<template>
  <div
    ref="root"
    class="picker"
    :class="{ 'picker--raised': raised, 'picker--muted': muted }"
    role="group"
    :aria-label="label"
  >
    <div class="picker__box">
      <div class="picker__row">
        <span class="picker__backdrop" aria-hidden="true" />
        <slot />
      </div>
      <slot name="below" />
    </div>
  </div>
</template>

<style scoped>
.picker {
  position: relative;
  height: var(--u-4);
  font-size: var(--size-body);
  color: var(--color-text);
}
.picker__box {
  position: absolute;
  left: 0;
  right: 0;
  top: var(--box-top);
  height: var(--box-height);
  overflow: hidden;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  /* The floating surface while grown (style.md §6): Paper with a 1px Line edge, no blur. */
  background: color-mix(in srgb, var(--color-surface) calc(var(--grow) * 100%), transparent);
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--color-border) calc(var(--grow) * 100%), transparent);
}
.picker--raised .picker__box {
  z-index: 12;
}
.picker__row {
  position: absolute;
  left: 0;
  right: 0;
  top: var(--row-top, 0);
  height: var(--u-4);
  padding-left: var(--row-pad, 0);
  display: flex;
  align-items: center;
}
/* One field behind the segments: opaque at Rest, so they read as one; it fades as they part. */
.picker__backdrop {
  position: absolute;
  inset: 0;
  background: var(--color-bg);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  opacity: calc((1 - var(--split)) * (1 - var(--grow)));
}
</style>
