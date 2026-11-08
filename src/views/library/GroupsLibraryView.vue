<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import LibraryRow from "../../components/Library/LibraryRow.vue";
import EmptyState from "../../components/ui/EmptyState.vue";
import Icon from "../../components/ui/Icon.vue";
import { useGroupTemplates } from "../../composables/useGroupTemplates";
import { useFlatListReorder } from "../../composables/useListReorder";
import { vGridBlock } from "../../composables/gridPlacement";

const router = useRouter();
const { load, groups, create, reorder: saveOrder, sizes: readSizes, error } = useGroupTemplates();
const treeCardRef = ref<HTMLElement | null>(null);
const listScrollRef = ref<HTMLElement | null>(null);
/** "4 members · 3h 20m" per group (V3.4 T55). */
const sizes = ref<Record<number, string>>({});

// Drag or ↑ / ↓ to reorder (V3.4 T55, the shared flat-list drag); delete is on the group's page.
const rows = useFlatListReorder({
  root: listScrollRef,
  area: treeCardRef,
  ids: () => groups.value.map((g) => g.id),
  save: saveOrder,
});
const { movingId, ghost, rowStyle, insertLine, pressRow, nudge } = rows;
const shown = computed(() => rows.order.value.flatMap((id) => groups.value.filter((g) => g.id === id)));
const ghostGroup = computed(() => groups.value.find((g) => g.id === ghost.value?.id) ?? null);

onMounted(async () => {
  rows.listen(true);
  await load();
  sizes.value = await readSizes();
});
onUnmounted(() => rows.stop());

async function addPomodoro() {
  const row = await create();
  await router.push({
    name: "library-group-sandbox",
    params: { id: String(row.id) },
    query: { pomodoro: "1" },
  });
}

async function addGroup() {
  const row = await create();
  await router.push({ name: "library-group-sandbox", params: { id: String(row.id) } });
}

function openGroup(id: number) {
  if (movingId.value != null) return;
  void router.push({ name: "library-group-sandbox", params: { id: String(id) } });
}
</script>

<template>
  <section class="page">
    <div ref="treeCardRef" v-grid-block class="tree-card">
      <header class="tree-head">Groups</header>
      <p v-if="error" class="err error-line">{{ error }}</p>
      <div class="card-body">
        <div ref="listScrollRef" class="tree-scroll">
          <EmptyState v-if="groups.length === 0">No groups yet.</EmptyState>
          <ul class="list">
            <li v-for="g in shown" :key="g.id">
              <LibraryRow
                class="row-link"
                :class="{ 'row-moving': movingId === g.id }"
                :style="rowStyle(g.id)"
                :data-row-id="g.id"
                data-group-row
                :grip-label="`Move ${g.name}`"
                @click="openGroup(g.id)"
                @grip-down="(e) => pressRow(g.id, e)"
                @nudge="(dir) => nudge(g.id, dir)"
              >
                <span class="topic" :title="g.name">{{ g.name }}</span>
                <template v-if="sizes[g.id]" #stat>{{ sizes[g.id] }}</template>
              </LibraryRow>
            </li>
          </ul>
          <div
            v-if="insertLine"
            class="insert-line"
            :style="{ top: `${insertLine.top}px`, left: `${insertLine.left}px`, width: `${insertLine.width}px` }"
          />
        </div>
      </div>
      <footer class="tree-foot">
        <button type="button" class="btn" @click="addPomodoro">
          <Icon name="plus" />Pomodoro
        </button>
        <button type="button" class="btn primary" @click="addGroup">
          <Icon name="plus" />Add
        </button>
      </footer>
    </div>

    <Teleport to="body">
      <div
        v-if="ghost && ghostGroup"
        class="row-ghost"
        :style="{ left: `${ghost.x}px`, top: `${ghost.y}px` }"
      >
        <span class="topic">{{ ghostGroup.name }}</span>
      </div>
    </Teleport>
  </section>
</template>

<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped src="../../styles/shared/rows.css"></style>
<style scoped src="../../styles/shared/library.css"></style>

<style scoped>
.tree-foot {
  display: flex;
  gap: 8px;
}

</style>
