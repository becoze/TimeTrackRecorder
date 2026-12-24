<script setup lang="ts">
import { onMounted, ref } from "vue";
import Icon from "../ui/Icon.vue";
import PopoverShell from "../ui/PopoverShell.vue";

const props = defineProps<{ card: HTMLElement; label: string; guard: string; columns: number }>();
const emit = defineEmits<{ close: [by: "pointer" | "key"] }>();
const body = ref<HTMLElement>();

onMounted(() => {
  const target = body.value?.querySelector<HTMLButtonElement>("[aria-pressed=true]") ??
    body.value?.querySelector("button");
  target?.focus({ preventScroll: true });
});

function navigate(event: KeyboardEvent) {
  const choices = [...body.value!.querySelectorAll("button")];
  const index = choices.indexOf(event.target as HTMLButtonElement);
  const count = choices.length;
  if (!count) return;
  const moves: Record<string, number> = {
    ArrowDown: props.columns, ArrowUp: -props.columns, ArrowRight: 1, ArrowLeft: -1,
    Home: -index, End: count - 1 - index,
  };
  if (index < 0 || typeof moves[event.key] !== "number") return;
  event.preventDefault();
  event.stopPropagation();
  choices[(index + moves[event.key] + count) % count].focus();
}

function leftMenu(event: FocusEvent) {
  const next = event.relatedTarget;
  if (next instanceof Element && !next.closest(props.guard)) emit("close", "pointer");
}
</script>

<template>
  <PopoverShell class="pop clock-menu" :guard="guard" :beside="card" role="dialog" :aria-label="label"
    @close="emit('close', $event)" @keydown="navigate" @focusout="leftMenu">
    <header>
      <h2>{{ label }}</h2>
      <button type="button" class="icon-btn quiet" aria-label="Close" title="Close" @click="emit('close', 'key')">
        <Icon name="close" />
      </button>
    </header>
    <div ref="body"><slot /></div>
  </PopoverShell>
</template>

<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped>
.clock-menu {
  z-index: 20;
  transform-origin: right var(--u-2);
  width: min(320px, 100vw - var(--u-2));
  max-height: calc(100dvh - var(--u-4));
  padding: var(--u-2);
  overscroll-behavior: contain;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--gap);
}
h2 {
  font-size: var(--size-section);
  line-height: var(--lh-section);
  margin: 0;
}
</style>
