<script setup lang="ts">
import { ref } from "vue";
import { useRouter } from "vue-router";
import { libraryError, newGroup } from "../../views/library/collection";
import type { InsertableGroup } from "../../composables/useGroupTemplates";
import ClockMenu from "../Review/ClockMenu.vue";

defineProps<{ card: HTMLElement; rows: InsertableGroup[] }>();
defineEmits<{ pick: [id: number]; close: [by: "pointer" | "key"] }>();
const router = useRouter();
const creating = ref(false);
async function create(pomodoro: boolean) {
  if (creating.value) return;
  creating.value = true;
  try { await router.push(await newGroup(pomodoro, true)); }
  catch (e) { libraryError(e); }
  finally { creating.value = false; }
}
</script>

<template>
  <ClockMenu data-insert-plan guard="[data-insert-plan]" :card="card" label="Import plan" :columns="1"
    class="list-pop" @close="$emit('close', $event)">
    <ul class="list">
      <li v-for="row in rows" :key="row.id">
        <button type="button" class="row" :title="row.name" @click="$emit('pick', row.id)">
          <span class="colours" aria-hidden="true">
            <i v-for="(part, index) in row.swatches" :key="index"
              :style="{ backgroundColor: part.colour, flexGrow: part.duration }" />
          </span>
          <span class="name">{{ row.name }}</span>
          <span class="span">{{ row.span }}</span>
        </button>
      </li>
    </ul>
    <footer>
      <button type="button" @click="create(false)">Create Group</button>
      <button type="button" @click="create(true)">Create Pomodoro</button>
      <button type="button" @click="router.push({ name: 'library-groups' })">Manage Groups</button>
    </footer>
  </ClockMenu>
</template>

<style scoped src="../../styles/shared/rows.css"></style>
<style scoped>
.list-pop.clock-menu {
  width: min(288px, 100vw - var(--u-2));
}
.row {
  width: 100%;
  align-items: center;
  text-align: left;
  padding: var(--u-1);
  min-height: calc(5 * var(--unit));
  background: transparent;
  color: var(--color-text);
}
.colours {
  display: flex;
  flex: 0 0 var(--u-3);
  gap: 2px;
  height: var(--u-2);
}
.colours i {
  min-width: 3px;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.name {
  flex: 1;
  min-width: 0;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.span {
  font-size: var(--size-body);
  color: var(--color-text-muted);
  font-variant-numeric: tabular-nums;
}
footer button { background: transparent; text-align: left; width: 100%; color: inherit; padding: var(--u-1); font-weight: 700; border-radius: var(--radius-control); corner-shape: var(--corner-shape); }
footer button:hover { background: var(--color-bg); }
footer {
  margin: var(--gap) 0 0;
  padding: var(--u-1) var(--u-1) 0;
  border-top: 1px solid var(--color-border);
}
</style>
