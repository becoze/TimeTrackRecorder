<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import TemplatePanel from "../../components/Library/TemplatePanel.vue";
import { useCategories } from "../../composables/useCategories";
import { useTemplates } from "../../composables/useTemplates";
import type { Template } from "../../lib/models/types";

const { load: loadTemplates, templates, create, update, remove, error } =
  useTemplates();
const { load: loadCategories, flat: categoryFlat, tree: categoryTree } =
  useCategories();

const cardBodyRef = ref<HTMLElement | null>(null);
const listScrollRef = ref<HTMLElement | null>(null);
const panelDockRef = ref<HTMLElement | null>(null);
const openId = ref<number | null>(null);
const pendingDelete = ref<number | null>(null);
const colourPickOpen = ref(false);
const panelTop = ref(2);
let noteTimer: ReturnType<typeof setTimeout> | null = null;

const openTpl = computed(() => {
  const id = openId.value;
  if (id == null) return null;
  return templates.value.find((t) => t.id === id) ?? null;
});

function onDocColourDown(e: PointerEvent) {
  if (!colourPickOpen.value) return;
  const t = e.target;
  if (t instanceof Element && t.closest("[data-colour-pick]")) return;
  colourPickOpen.value = false;
}

onMounted(() => {
  void loadTemplates();
  void loadCategories();
  window.addEventListener("resize", syncPanelFollow);
  document.addEventListener("pointerdown", onDocColourDown, true);
});
onUnmounted(() => {
  window.removeEventListener("resize", syncPanelFollow);
  document.removeEventListener("pointerdown", onDocColourDown, true);
  if (noteTimer) clearTimeout(noteTimer);
});

function togglePanel(tpl: Template) {
  colourPickOpen.value = false;
  if (openId.value === tpl.id) {
    openId.value = null;
    void nextTick(syncPanelFollow);
    return;
  }
  openId.value = tpl.id;
  void nextTick(syncPanelFollow);
}

function syncPanelFollow() {
  const id = openId.value;
  const body = cardBodyRef.value;
  const scroll = listScrollRef.value;
  const dock = panelDockRef.value;
  if (id == null || !body || !scroll) {
    panelTop.value = 2;
    return;
  }
  const bodyBox = body.getBoundingClientRect();
  const clip = scroll.getBoundingClientRect();
  const minTop = 2;
  const panelH = dock?.getBoundingClientRect().height ?? 280;
  const maxTop = Math.max(minTop, bodyBox.height - panelH);
  const row = scroll.querySelector<HTMLElement>(
    `[data-tpl-row][data-tpl-id="${id}"]`,
  );
  if (!row) {
    panelTop.value = minTop;
    return;
  }
  const r = row.getBoundingClientRect();
  let next: number;
  if (r.bottom < clip.top) next = minTop;
  else if (r.top > clip.bottom) next = maxTop;
  else next = r.top - bodyBox.top;
  panelTop.value = Math.min(maxTop, Math.max(minTop, next));
}

watch(openTpl, async () => {
  await nextTick();
  syncPanelFollow();
});

function onNoteUpdate(note: string | null) {
  const id = openId.value;
  if (id == null) return;
  if (noteTimer) clearTimeout(noteTimer);
  noteTimer = setTimeout(() => {
    void update(id, { note });
  }, 200);
}

function closePanel() {
  const tpl = openTpl.value;
  if (tpl) togglePanel(tpl);
}

function askDelete() {
  const id = openId.value;
  if (id != null) pendingDelete.value = id;
}

function onTopicUpdate(topic: string) {
  const id = openId.value;
  if (id != null) void update(id, { topic });
}

function onColourUpdate(hex: string) {
  const id = openId.value;
  if (id == null) return;
  void update(id, { colour: hex });
  colourPickOpen.value = false;
}

function onCategoryIdsUpdate(ids: number[]) {
  const id = openId.value;
  if (id != null) void update(id, { category_ids: ids });
}

async function addTemplate() {
  await create();
}

function confirmDelete() {
  const id = pendingDelete.value;
  pendingDelete.value = null;
  if (id == null) return;
  if (openId.value === id) openId.value = null;
  void remove(id);
}
</script>

<template>
  <section class="page">
    <div class="tree-card">
      <header class="tree-head">Templates</header>
      <p v-if="error" class="err">{{ error }}</p>
      <div ref="cardBodyRef" class="card-body">
        <div
          ref="listScrollRef"
          class="tree-scroll"
          @scroll="syncPanelFollow"
        >
          <p v-if="templates.length === 0" class="empty">No templates yet.</p>
          <ul class="list">
            <li
              v-for="tpl in templates"
              :key="tpl.id"
              class="row"
              :class="{ open: openId === tpl.id }"
              data-tpl-row
              :data-tpl-id="tpl.id"
              @click="togglePanel(tpl)"
            >
              <span
                class="swatch"
                :style="{ background: tpl.colour }"
              />
              <span class="topic" :title="tpl.topic">{{ tpl.topic }}</span>
            </li>
          </ul>
        </div>
        <div
          v-if="openTpl"
          class="panel-layer"
          :style="{ top: `${panelTop}px` }"
        >
          <div ref="panelDockRef" class="panel-dock">
            <TemplatePanel
              :key="openTpl.id"
              :template="openTpl"
              :colour-pick-open="colourPickOpen"
              :category-flat="categoryFlat"
              :category-tree="categoryTree"
              @close="closePanel"
              @ask-delete="askDelete"
              @update-topic="onTopicUpdate"
              @update-colour="onColourUpdate"
              @update-category-ids="onCategoryIdsUpdate"
              @update-note="onNoteUpdate"
              @toggle-colour-pick="colourPickOpen = !colourPickOpen"
              @close-colour-pick="colourPickOpen = false"
            />
          </div>
        </div>
      </div>
      <footer class="tree-foot">
        <button type="button" class="btn primary" @click="addTemplate">
          + Add
        </button>
      </footer>
    </div>

    <div v-if="pendingDelete != null" class="overlay" role="dialog">
      <div class="dialog">
        <h3>Delete this template?</h3>
        <p>Removes it from the Library and Apply list. Timeline AOs stay.</p>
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
.row:hover,
.row.open {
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
.panel-layer {
  position: absolute;
  top: 2px;
  right: 8px;
  width: min(280px, calc(100% - 16px));
  z-index: 3;
  pointer-events: none;
  overflow: visible;
}
.panel-dock {
  position: relative;
  z-index: 1;
  width: 100%;
  min-width: 0;
  pointer-events: auto;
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
