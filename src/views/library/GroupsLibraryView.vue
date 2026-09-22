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

<style scoped>
.page {
  position: relative;
}
.tree-card {
  display: flex;
  flex-direction: column;
  width: 50%;
  max-height: min(36rem, calc(100vh - 12rem));
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-text) 10%, transparent);
}
.card-body {
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-height: 0;
  min-width: 0;
}
.tree-head {
  flex: 0 0 auto;
  padding: 10px 12px 8px;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-text);
}
.tree-scroll {
  position: relative;
  flex: 1 1 auto;
  width: 100%;
  min-width: 0;
  min-height: 8rem;
  overflow: auto;
  padding: 4px 10px 8px;
  scrollbar-width: thin;
  scrollbar-color: var(--color-text-muted) transparent;
}
.tree-scroll::-webkit-scrollbar {
  width: 4px;
}
.tree-scroll::-webkit-scrollbar-button {
  display: none;
  width: 0;
  height: 0;
}
.tree-scroll::-webkit-scrollbar-thumb {
  background: var(--color-text-muted);
  border-radius: 999px;
}
.tree-scroll::-webkit-scrollbar-track {
  background: transparent;
}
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
.empty,
.err {
  font-size: 13px;
  margin: 0 0 8px;
}
.err {
  color: #c53030;
  padding: 0 12px;
}
.btn {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: 6px;
  padding: 6px 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.btn.primary {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: #fff;
}
.btn.danger {
  color: #c53030;
}
.overlay {
  position: fixed;
  inset: 0;
  background: color-mix(in srgb, var(--color-text) 28%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
  z-index: 30;
}
.dialog {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
  max-width: 22rem;
}
.dialog h3 {
  margin: 0 0 var(--space-2);
  font-size: 15px;
}
.dialog p {
  margin: 0 0 var(--space-3);
  font-size: 13px;
  color: var(--color-text-muted);
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
