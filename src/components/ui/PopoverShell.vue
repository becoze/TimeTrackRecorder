<script setup lang="ts">
// One floating pop-up box (V3.3 T49): Insert plan (Review), Import and the Pomodoro builder
// (sandbox). It opens 4px under its button, right-aligned, and closes on a pointer down outside
// `guard` or on Esc — both caught before other handlers. Size and content stay with each pop-up.
import { onMounted, onUnmounted } from "vue";

const props = withDefaults(
  defineProps<{
    /** Selector for the area that doesn't close it: the pop-up plus the button that opens it. */
    guard: string;
    /** Root element; the Pomodoro builder needs `form`. */
    tag?: string;
  }>(),
  { tag: "div" },
);

const emit = defineEmits<{ close: [] }>();

function onDocPointer(e: PointerEvent) {
  const t = e.target;
  if (t instanceof Element && t.closest(props.guard)) return;
  emit("close");
}

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  emit("close");
}

onMounted(() => {
  document.addEventListener("pointerdown", onDocPointer, true);
  window.addEventListener("keydown", onKey, true);
});

onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocPointer, true);
  window.removeEventListener("keydown", onKey, true);
});
</script>

<template>
  <component :is="tag" class="popover">
    <slot />
  </component>
</template>

<style scoped>
.popover {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 8;
  overflow: auto;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-text) 12%, transparent);
}
</style>
