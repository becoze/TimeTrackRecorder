<script setup lang="ts">
import PopoverShell from "../ui/PopoverShell.vue";
import type { Template } from "../../lib/models/types";

defineProps<{
  templates: Template[];
}>();

const emit = defineEmits<{
  pick: [id: number];
  close: [];
}>();
</script>

<template>
  <PopoverShell
    guard="[data-group-import]"
    class="import-pop list-pop"
    data-group-import
    role="listbox"
    aria-label="Import template"
    @close="emit('close')"
  >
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
  </PopoverShell>
</template>

<style scoped src="../../styles/shared/popover-list.css"></style>
<style scoped>
.import-pop {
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
.row {
  align-items: center;
  padding: 6px 4px;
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
