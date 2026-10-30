<script setup lang="ts">
import PopoverShell from "../ui/PopoverShell.vue";

defineProps<{
  rows: { id: number; name: string; span: string }[];
}>();

const emit = defineEmits<{
  pick: [id: number];
  close: [];
}>();
</script>

<template>
  <PopoverShell
    guard="[data-insert-plan]"
    class="pop list-pop"
    data-insert-plan
    role="listbox"
    aria-label="Insert group"
    @close="emit('close')"
  >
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
  </PopoverShell>
</template>

<style scoped src="../../styles/shared/rows.css"></style>
<style scoped src="../../styles/shared/popover-list.css"></style>
<style scoped>
.row {
  align-items: baseline;
  justify-content: space-between;
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.span {
  flex: none;
  font-size: var(--size-body);
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}
</style>
