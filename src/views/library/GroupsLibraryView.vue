<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import DialogShell from "../../components/ui/DialogShell.vue";
import { useGroupTemplates } from "../../composables/useGroupTemplates";
import { vGridBlock } from "../../composables/gridPlacement";

const router = useRouter();
const { load, groups, create, remove, error } = useGroupTemplates();
const pendingDelete = ref<number | null>(null);

onMounted(() => {
  void load();
});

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
  void router.push({ name: "library-group-sandbox", params: { id: String(id) } });
}

function askDelete(id: number, e: Event) {
  e.stopPropagation();
  pendingDelete.value = id;
}

function confirmDelete() {
  const id = pendingDelete.value;
  pendingDelete.value = null;
  if (id == null) return;
  void remove(id);
}
</script>

<template>
  <section class="page">
    <div v-grid-block class="tree-card">
      <header class="tree-head">Groups</header>
      <p v-if="error" class="err">{{ error }}</p>
      <div class="card-body">
        <div class="tree-scroll">
          <p v-if="groups.length === 0" class="empty">No groups yet.</p>
          <ul class="list">
            <li
              v-for="g in groups"
              :key="g.id"
              class="row"
              @click="openGroup(g.id)"
            >
              <span class="topic" :title="g.name">{{ g.name }}</span>
              <button
                type="button"
                class="trash"
                title="Delete group"
                aria-label="Delete group"
                @click="askDelete(g.id, $event)"
              >
                ⌫
              </button>
            </li>
          </ul>
        </div>
      </div>
      <footer class="tree-foot">
        <button type="button" class="btn" @click="addPomodoro">
          + Pomodoro
        </button>
        <button type="button" class="btn primary" @click="addGroup">
          + Add
        </button>
      </footer>
    </div>

    <DialogShell v-if="pendingDelete != null" title="Delete this group?" @cancel="pendingDelete = null">
      <p>Removes it from the Library. Timeline AOs stay.</p>
      <template #actions>
        <button type="button" class="btn" @click="pendingDelete = null">
          Cancel
        </button>
        <button type="button" class="btn danger" @click="confirmDelete">
          Delete
        </button>
      </template>
    </DialogShell>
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
.trash {
  flex: 0 0 auto;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  font-size: var(--size-body);
  padding: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  width: 24px;
  height: 24px;
}
.trash:hover {
  color: var(--color-text);
}

</style>
