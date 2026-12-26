<script setup lang="ts">
import GroupSummary from "../../components/Editor/GroupSummary.vue";
import DeleteButton from "../../components/ui/DeleteButton.vue";
import LibraryOverview from "../../components/Library/LibraryOverview.vue";
import { useCollection, libraryError, newGroup } from "./collection";
import { showDeleted } from "../../composables/deleteToast";
import { useCategories } from "../../composables/useCategories";
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { useRouter } from "vue-router";
import GroupSwatches from "../../components/Library/GroupSwatches.vue";
import LibraryRow from "../../components/Library/LibraryRow.vue";
import EmptyState from "../../components/ui/EmptyState.vue";
import Icon from "../../components/ui/Icon.vue";
import { groupSwatches, useGroupTemplates } from "../../composables/useGroupTemplates";
import { useFlatListReorder } from "../../composables/useListReorder";

const router = useRouter();
const { load, groups, copy, remove, allMembers, reorder: saveOrder, sizes: readSizes, error } = useGroupTemplates();
const treeCardRef = ref<HTMLElement | null>(null);
const listScrollRef = ref<HTMLElement | null>(null);
/** "4 members · 3h 20m" per group (V3.4 T55). */
const sizes = ref<Record<number, string>>({});

const { selected } = useCollection("groups", listScrollRef);
const current = computed(() => groups.value.find(g => g.uuid === selected.value));
const members = ref<Awaited<ReturnType<typeof allMembers>>>([]);
const swatches = computed(() => groupSwatches(members.value));
const own = computed(() => members.value.filter(m => m.group_id === current.value?.id));
const { load: loadTags } = useCategories();
const ready = ref(false);
const rows = useFlatListReorder({
  root: listScrollRef,
  area: treeCardRef,
  items: groups,
  save: saveOrder,
});
const { movingId, shown, ghost, ghostItem: ghostGroup, rowStyle, insertLine, pressRow, nudge } = rows;

onMounted(async () => {
  rows.listen(true);
  try {
    await Promise.all([load(), loadTags(), refreshMembers()]);
    sizes.value = await readSizes(members.value);
    ready.value = true;
  } catch (e) { libraryError(e); }
});
onUnmounted(() => rows.stop());

async function refreshMembers() {
  members.value = await allMembers();
}

async function addGroup(pomodoro = false) {
  try { await router.push(await newGroup(pomodoro)); }
  catch (e) { libraryError(e); }
}

async function duplicate() {
  if (!current.value || !ready.value) return;
  try {
    const group = await copy(current.value.name + " copy", own.value);
    await refreshMembers();
    sizes.value = await readSizes(members.value);
    selected.value = group.uuid;
    await nextTick();
    if (listScrollRef.value) listScrollRef.value.scrollTop = listScrollRef.value.scrollHeight;
  } catch (e) { libraryError(e); }
}

async function deleteGroup() {
  const group = current.value;
  if (!group) return;
  try {
    if (await remove(group.id)) {
      selected.value = undefined;
      showDeleted(`Group “${group.name}”`);
    }
  } catch (e) { libraryError(e); }
}

function openGroup(id: number) {
  if (movingId.value != null) return;
  void router.push({ name: "library-group-sandbox", params: { id: String(id) } });
}
</script>

<template>
  <section class="page">
    <div ref="treeCardRef" class="tree-card">
      <header class="tree-head">Groups</header>
      <p v-if="error" class="err error-line">{{ error }}</p>
      <div class="card-body">
        <div ref="listScrollRef" class="tree-scroll panel-scroll">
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
                :open="selected === g.uuid"
                tabindex="0"
                @keydown.enter.self="openGroup(g.id)"
                @keydown.space.self.prevent="selected = g.uuid"
                @click="selected = g.uuid"
                @dblclick="openGroup(g.id)"
                @grip-down="(e) => pressRow(g.id, e)"
                @nudge="(dir) => nudge(g.id, dir)"
              >
                <GroupSwatches :swatches="swatches.get(g.id)" />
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
        <button type="button" class="btn" @click="addGroup()"><Icon name="plus" />Create Group</button>
        <button type="button" class="btn" @click="addGroup(true)"><Icon name="timer" />Create Pomodoro</button>
      </footer>
    </div>
    <div v-if="current && ready" class="panel-layer preview">
      <header class="tools">
        <button class="btn emphasis" @click="openGroup(current.id)"><Icon name="pen" />Edit Group</button>
        <button class="btn icon" @click="duplicate" aria-label="Duplicate" title="Duplicate"><Icon name="copy" /></button>
        <DeleteButton look="bare" align="start" label="Delete group" within=".preview" @confirm="deleteGroup" />
        <button class="btn icon" title="Close preview" aria-label="Close preview" @click="selected = undefined"><Icon name="close" /></button>
      </header>
      <GroupSummary :key="current.uuid" :title="current.name" :members="own" />
    </div>
    <LibraryOverview v-else collection="Groups" :count="groups.length">
      <button class="btn" @click="addGroup()"><Icon name="plus" />Create Group</button>
      <button class="btn" @click="addGroup(true)"><Icon name="timer" />Create Pomodoro</button>
    </LibraryOverview>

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

<style scoped src="../../styles/shared/actions.css"></style>
<style scoped src="../../styles/shared/rows.css"></style>
<style scoped src="../../styles/shared/library.css"></style>

<style scoped>
.preview { display: flex; flex-direction: column; min-height: 0; }
.preview { overflow: hidden; background: transparent; gap: var(--gap); }
.tools { padding: var(--gap) var(--pad); display: flex; align-items: center; flex-wrap: wrap; gap: var(--gap); background: var(--color-surface); border-radius: var(--radius-block); corner-shape: var(--corner-shape); --control-h: var(--action-h); }
.tools > :last-child { margin-left: auto; }
.row-link :deep(.lib-row__stat) { padding-left: var(--u-4); }
</style>
