<script setup lang="ts">
import { onMounted, onUnmounted } from "vue";
import type { Template } from "../../lib/models/types";

defineProps<{
  templates: Template[];
}>();

const emit = defineEmits<{
  pick: [id: number];
  close: [];
}>();

function onDocPointer(e: PointerEvent) {
  const t = e.target;
  if (t instanceof Element && t.closest("[data-group-import]")) return;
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
  <div class="import-pop" data-group-import role="listbox" aria-label="Import template">
    <p v-if="templates.length === 0" class="empty">No templates yet.</p>
    <ul v-else class="list">
      <li
        v-for="tpl in templates"
        :key="tpl.id"
        class="row"
        role="option"
        :title="tpl.topic"
        @click="emit('pick', tpl.id)"
      >
        <span class="swatch" :style="{ background: tpl.colour }" />
        <span class="topic">{{ tpl.topic }}</span>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.import-pop {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 8;
  width: min(280px, 70vw);
  max-height: min(16rem, 50vh);
  overflow: auto;
  padding: 4px 6px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-text) 12%, transparent);
  scrollbar-width: thin;
  scrollbar-color: var(--color-text-muted) transparent;
}
.import-pop::-webkit-scrollbar {
  width: 4px;
}
.import-pop::-webkit-scrollbar-thumb {
  background: var(--color-text-muted);
  border-radius: 999px;
}
.empty {
  margin: 0;
  padding: 8px 6px;
  font-size: 13px;
  color: var(--color-text-muted);
}
.list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 4px;
  border-radius: 6px;
  cursor: pointer;
}
.row:hover {
  background: color-mix(in srgb, var(--color-text) 6%, transparent);
}
.swatch {
  flex: 0 0 auto;
  width: 14px;
  height: 14px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
}
.topic {
  min-width: 0;
  flex: 1 1 auto;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
