<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useRouter } from "vue-router";
import { useGroupTemplates } from "../../composables/useGroupTemplates";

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
    <div class="tree-card">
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

    <div v-if="pendingDelete != null" class="overlay" role="dialog">
      <div class="dialog">
        <h3>Delete this group?</h3>
        <p>Removes it from the Library. Timeline AOs stay.</p>
        <div class="dialog-actions">
          <button type="button" class="btn" @click="pendingDelete = null">
            Cancel
          </button>
          <button type="button" class="btn danger" @click="confirmDelete">
            Delete
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped src="../../styles/shared/library.css"></style>

<style scoped>
.tree-foot {
  flex: 0 0 auto;
  display: flex;
  gap: 8px;
  padding: 8px 10px 10px;
  border-top: 1px solid var(--color-border);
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
.topic {
  min-width: 0;
  flex: 1 1 auto;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.trash {
  flex: 0 0 auto;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  font-size: 14px;
  padding: 2px 4px;
  border-radius: 4px;
}
.trash:hover {
  color: #c53030;
  background: color-mix(in srgb, #c53030 10%, transparent);
}

</style>
