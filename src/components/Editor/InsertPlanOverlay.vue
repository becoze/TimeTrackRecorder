<script setup lang="ts">
import { onMounted, onUnmounted } from "vue";

defineProps<{
  rows: { id: number; name: string; span: string }[];
}>();

const emit = defineEmits<{
  pick: [id: number];
  close: [];
}>();

function onDocPointer(e: PointerEvent) {
  const t = e.target;
  if (t instanceof Element && t.closest("[data-insert-plan]")) return;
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
  <div class="pop" data-insert-plan role="listbox" aria-label="Insert group">
    <ul class="list">
      <li
        v-for="row in rows"
        :key="row.id"
        class="row"
        role="option"
        :title="row.name"
        @click="emit('pick', row.id)"
      >
        <span class="name">{{ row.name }}</span>
        <span class="span">{{ row.span }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.pop {
  position: absolute;
  top: calc(100% + 4px);
  left: 0;
  z-index: 8;
  width: min(280px, 70vw);
  max-height: min(16rem, 50vh);
  overflow: auto;
  padding: 4px 6px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-text) 12%, transparent);
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  cursor: pointer;
}
.row:hover {
  background: color-mix(in srgb, var(--color-text) 6%, transparent);
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.span {
  flex: none;
  font-size: 12px;
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}
</style>
