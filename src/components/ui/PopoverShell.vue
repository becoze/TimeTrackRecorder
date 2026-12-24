<script setup lang="ts">
// One floating pop-up box (V3.3 T49): Insert plan (Review), Import and the Pomodoro builder
// (sandbox). It opens on the grid lines under its button, right-aligned (V3.2 T25 Q5c: the
// wrapper around the button is the anchor), and closes on a pointer down outside
// `guard` or on Esc — both caught before other handlers (composables/useDismiss.ts, V3.4 T57).
// Size and content stay with each pop-up.
import { onMounted, onUnmounted } from "vue";
import { vGridAnchor } from "../../composables/gridPlacement";
import { useDismiss } from "../../composables/useDismiss";

const props = withDefaults(
  defineProps<{
    /** Selector for the area that doesn't close it: the pop-up plus the button that opens it. */
    guard: string;
    /** Place a teleported pop-up next to this card, clear of its scroll container. */
    beside?: HTMLElement;
    /** Root element; the Pomodoro builder needs `form`. */
    tag?: string;
    /** Right-aligned under its button, or centred (the Sort and Curve rows, V3.4 T67 Q33). */
    align?: "end" | "centre";
    /** As wide as its content, rounded up to whole squares (Q33). */
    fit?: boolean;
  }>(),
  { tag: "div", align: "end", fit: false },
);

const emit = defineEmits<{ close: [by: "pointer" | "key"] }>();

const { listen } = useDismiss({
  inside: (t) => t.closest(props.guard) != null,
  dismiss: by => emit("close", by),
  stop: !!props.beside,
});

onMounted(() => listen(true));
onUnmounted(() => listen(false));
</script>

<template>
  <component :is="tag" v-grid-anchor="{ align, fit, beside }" class="popover surface-float">
    <slot />
  </component>
</template>

<style scoped>
.popover {
  position: absolute;
  z-index: 8;
  overflow: auto;
}
</style>
