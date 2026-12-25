<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from "vue";
import { onBeforeRouteLeave, useRouter } from "vue-router";
import LibraryOverview from "../../components/Library/LibraryOverview.vue";
import { useCollection, libraryError, newGroup, tagForTemplate, seedTemplate } from "./collection";
import { nextColour } from "../../lib/timeline/colourCycle";
import { formatDuration } from "../../lib/review/daySummary";
import LibraryRow from "../../components/Library/LibraryRow.vue";
import TemplatePanel from "../../components/Library/TemplatePanel.vue";
import { showDeleted } from "../../composables/deleteToast";
import EmptyState from "../../components/ui/EmptyState.vue";
import Icon from "../../components/ui/Icon.vue";
import { useCategories } from "../../composables/useCategories";
import { useFlatListReorder } from "../../composables/useListReorder";
import { useTemplateNote } from "../../composables/useTemplateNote";
import { useTemplates } from "../../composables/useTemplates";
import { vGridBlock } from "../../composables/gridPlacement";
import type { Template } from "../../lib/models/types";

const { load: loadTemplates, templates, createFrom, update, remove, reorder: saveOrder, error } =
  useTemplates();
const { load: loadCategories } = useCategories();

const treeCardRef = ref<HTMLElement | null>(null);
const listScrollRef = ref<HTMLElement | null>(null);
const router = useRouter();
let seed = tagForTemplate;
seedTemplate(null);
const { selected, adding, begin } = useCollection("templates", listScrollRef);
const openId = computed(() => templates.value.find(t => t.uuid === selected.value)?.id ?? null);
if (seed != null) begin();
const colourPickOpen = ref(false);

// Reordering leaves the selected Template open.
const rows = useFlatListReorder({
  root: listScrollRef,
  area: treeCardRef,
  items: templates,
  save: saveOrder,
});
const { movingId, shown, ghost, ghostItem: ghostTpl, rowStyle, insertLine, pressRow, nudge } = rows;

const openTpl = computed(() => {
  const id = openId.value;
  if (id == null) return null;
  return templates.value.find((t) => t.id === id) ?? null;
});
const { note, flush, discard } = useTemplateNote(openTpl);
onBeforeRouteLeave(flush);

function onDocColourDown(e: PointerEvent) {
  if (!colourPickOpen.value) return;
  const t = e.target;
  if (t instanceof Element && t.closest("[data-colour-pick]")) return;
  colourPickOpen.value = false;
}

onMounted(() => {
  void loadTemplates();
  void loadCategories();
  document.addEventListener("pointerdown", onDocColourDown, true);
  rows.listen(true);
});
onUnmounted(() => {
  rows.stop();
  document.removeEventListener("pointerdown", onDocColourDown, true);
});

function togglePanel(tpl: Template) {
  if (movingId.value != null) return;
  colourPickOpen.value = false;
  selected.value = selected.value === tpl.uuid ? undefined : tpl.uuid;
}

function closePanel() {
  const tpl = openTpl.value;
  if (tpl) togglePanel(tpl);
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

async function addTemplate(name: string) {
  try {
    const tpl = await createFrom({ topic: name, colour: nextColour(templates.value[templates.value.length - 1]?.colour),
      note: null, category_ids: seed == null ? [] : [seed] });
    seed = null;
    selected.value = tpl.uuid;
    await nextTick();
    if (listScrollRef.value) listScrollRef.value.scrollTop = listScrollRef.value.scrollHeight;
  } catch (e) { libraryError(e); }
}

async function duplicate() {
  await flush();
  const tpl = openTpl.value;
  if (!tpl) return;
  try {
    selected.value = (await createFrom({ ...tpl, topic: tpl.topic + " copy" })).uuid;
    await nextTick();
    if (listScrollRef.value) listScrollRef.value.scrollTop = listScrollRef.value.scrollHeight;
  } catch (e) { libraryError(e); }
}

async function makeGroup() {
  await flush();
  if (openTpl.value) {
    try { await router.push(await newGroup(false, false, openTpl.value)); }
    catch (e) { libraryError(e); }
  }
}

/** The tick on the panel's trash (T57): the panel closes, the template goes, a toast says so. */
async function deleteOpen() {
  const tpl = openTpl.value;
  if (!tpl) return;
  const lastSave = discard();
  selected.value = undefined;
  await lastSave;
  await remove(tpl.id);
  showDeleted(`Template “${tpl.topic}”`);
}
</script>

<template>
  <section class="page">
    <div ref="treeCardRef" v-grid-block class="tree-card">
      <header class="tree-head">Templates</header>
      <p v-if="error" class="err error-line">{{ error }}</p>
      <div class="card-body">
        <div
          ref="listScrollRef"
          class="tree-scroll"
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
                <template v-if="tpl.duration_min" #stat>{{ formatDuration(tpl.duration_min) }}</template>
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
        <button type="button" class="btn primary" @click="begin">
          <Icon name="plus" />Create Template
        </button>
      </footer>
    </div>

        <div
          v-if="openTpl && !adding"
          class="panel-layer"
        >
          <div class="panel-dock">
            <TemplatePanel
              :key="openTpl.id"
              v-model:note="note"
              :template="openTpl"
              :colour-pick-open="colourPickOpen"
              @close="closePanel"
              @make-group="makeGroup"
              @duplicate="duplicate"
              @update-duration="update(openTpl.id, { duration_min: $event }).catch(libraryError)"
              @delete="deleteOpen"
              @update-topic="onTopicUpdate"
              @update-colour="onColourUpdate"
              @update-category-ids="onCategoryIdsUpdate"
              @toggle-colour-pick="colourPickOpen = !colourPickOpen"
              @close-colour-pick="colourPickOpen = false"
            />
          </div>
        </div>
    <LibraryOverview
      v-else :key="String(adding)" collection="Templates" :count="templates.length" :adding="adding"
      :detail="templates.filter(t => t.duration_min).length + ' with a default duration'"
      @cancel="adding = false; seed = null" @create="addTemplate">
      <button type="button" class="btn primary" @click="begin">Create Template</button>
    </LibraryOverview>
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

  </section>
</template>

<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped src="../../styles/shared/rows.css"></style>
<style scoped src="../../styles/shared/library.css"></style>

<style scoped>

</style>
