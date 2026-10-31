<script setup lang="ts">
// One dialog (V3.2 T24, CP-1): every confirm in the app. It covers the whole window and renders at
// the page root, so no transformed parent can trap it. The page owns the trigger, the buttons and
// what Cancel does. Esc cancels (caught before other handlers); focus starts on the first action
// and returns to where it was when the dialog closes.
import { nextTick, onMounted, onUnmounted, ref, useId } from "vue";

defineProps<{ title: string }>();
const emit = defineEmits<{ cancel: [] }>();

const titleId = useId();
const actions = ref<HTMLElement | null>(null);
let returnFocus: Element | null = null;

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  emit("cancel");
}

onMounted(() => {
  returnFocus = document.activeElement;
  window.addEventListener("keydown", onKey, true);
  void nextTick(() => actions.value?.querySelector("button")?.focus());
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKey, true);
  if (returnFocus instanceof HTMLElement) returnFocus.focus();
});
</script>

<template>
  <Teleport to="body">
    <div class="dialog-backdrop">
      <div class="dialog" role="dialog" aria-modal="true" :aria-labelledby="titleId">
        <h3 :id="titleId" class="dialog-title">{{ title }}</h3>
        <div v-if="$slots.default" class="dialog-body"><slot /></div>
        <div ref="actions" class="dialog-actions"><slot name="actions" /></div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.dialog-backdrop {
  position: fixed;
  inset: 0;
  z-index: 50;
  display: grid;
  place-items: center;
  padding: var(--space-4);
  background: var(--backdrop);
}

.dialog {
  width: min(24rem, 100%);
  padding: var(--space-4);
  background: var(--color-surface);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
}

.dialog-title {
  margin: 0 0 var(--space-2);
  font-size: var(--size-title);
  line-height: var(--lh-title);
  font-weight: 700;
}

/* The body comes from the page; type and colour inherit, the margin is reset here (T24 CHK-3). */
.dialog-body {
  margin: 0 0 var(--space-4);
  font-size: var(--size-body);
  line-height: var(--lh-prose);
  color: var(--color-text-muted);
}

.dialog-body :slotted(p) {
  margin: 0;
}

.dialog-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
