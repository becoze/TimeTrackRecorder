<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import LibraryRow from "../../components/Library/LibraryRow.vue";
import TemplatePanel from "../../components/Library/TemplatePanel.vue";
import DialogShell from "../../components/ui/DialogShell.vue";
import EmptyState from "../../components/ui/EmptyState.vue";
import Icon from "../../components/ui/Icon.vue";
import { useCategories } from "../../composables/useCategories";
import { useFlatListReorder } from "../../composables/useListReorder";
import { useTemplates } from "../../composables/useTemplates";
import { gridOrigin, vGridBlock } from "../../composables/gridPlacement";
import { lineAtOrBefore } from "../../lib/layout/grid";
import type { Template } from "../../lib/models/types";

const { load: loadTemplates, templates, create, update, remove, reorder: saveOrder, error } =
  useTemplates();
const { load: loadCategories } = useCategories();

const treeCardRef = ref<HTMLElement | null>(null);
const cardBodyRef = ref<HTMLElement | null>(null);
const listScrollRef = ref<HTMLElement | null>(null);
const panelDockRef = ref<HTMLElement | null>(null);
const openId = ref<number | null>(null);
const pendingDelete = ref<number | null>(null);
const colourPickOpen = ref(false);
const panelTop = ref(2);
let noteTimer: ReturnType<typeof setTimeout> | null = null;

// Drag or ↑ / ↓ to reorder (V3.4 T55, the shared flat-list drag); the panel follows its row.
const rows = useFlatListReorder({
  root: listScrollRef,
  area: treeCardRef,
  ids: () => templates.value.map((t) => t.id),
  save: saveOrder,
  onFrame: syncPanelFollow,
});
const { movingId, ghost, rowStyle, insertLine, pressRow, nudge } = rows;
const shown = computed(() =>
  rows.order.value.flatMap((id) => templates.value.filter((t) => t.id === id)),
);
const ghostTpl = computed(() => templates.value.find((t) => t.id === ghost.value?.id) ?? null);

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
  rows.listen(true);
});
onUnmounted(() => {
  rows.stop();
  window.removeEventListener("resize", syncPanelFollow);
  document.removeEventListener("pointerdown", onDocColourDown, true);
  if (noteTimer) clearTimeout(noteTimer);
});

function togglePanel(tpl: Template) {
  if (movingId.value != null) return;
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
  // Its top rounds down to a grid line; the clamp stays as it was (V3.2 T25 CHK-3).
  const top = Math.min(maxTop, Math.max(minTop, next));
  panelTop.value = lineAtOrBefore(bodyBox.top + top, gridOrigin(body).y) - bodyBox.top;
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
    <div ref="treeCardRef" v-grid-block class="tree-card">
      <header class="tree-head">Templates</header>
      <p v-if="error" class="err error-line">{{ error }}</p>
      <div ref="cardBodyRef" class="card-body">
        <div
          ref="listScrollRef"
          class="tree-scroll"
          @scroll="syncPanelFollow"
        >
          <EmptyState v-if="templates.length === 0">No templates yet.</EmptyState>
          <ul class="list">
            <li v-for="tpl in shown" :key="tpl.id">
              <LibraryRow
                class="row-link"
                :class="{ 'row-moving': movingId === tpl.id }"
                :style="rowStyle(tpl.id)"
                :data-row-id="tpl.id"
                data-tpl-row
                :data-tpl-id="tpl.id"
                :open="openId === tpl.id"
                :grip-label="`Move ${tpl.topic}`"
                @click="togglePanel(tpl)"
                @grip-down="(e) => pressRow(tpl.id, e)"
                @nudge="(dir) => nudge(tpl.id, dir)"
              >
                <span class="swatch" :style="{ background: tpl.colour }" />
                <span class="topic" :title="tpl.topic">{{ tpl.topic }}</span>
              </LibraryRow>
            </li>
          </ul>
          <div
            v-if="insertLine"
            class="insert-line"
            :style="{ top: `${insertLine.top}px`, left: `${insertLine.left}px`, width: `${insertLine.width}px` }"
          />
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
          <Icon name="plus" />Add
        </button>
      </footer>
    </div>

    <Teleport to="body">
      <div
        v-if="ghost && ghostTpl"
        class="row-ghost"
        :style="{ left: `${ghost.x}px`, top: `${ghost.y}px` }"
      >
        <span class="swatch" :style="{ background: ghostTpl.colour }" />
        <span class="topic">{{ ghostTpl.topic }}</span>
      </div>
    </Teleport>

    <DialogShell v-if="pendingDelete != null" title="Delete this template?" @cancel="pendingDelete = null">
      <p>Removes it from the Library and Apply list. Timeline AOs stay.</p>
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

</style>
