<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import AoNoteEditor from "../Editor/AoNoteEditor.vue";
import CategoryBranch from "./CategoryBranch.vue";
import CategoryTag from "./CategoryTag.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import type { CategoryTreeNode } from "../../lib/categories/nest";
import type { Category, Template } from "../../lib/models/types";

const props = defineProps<{
  template: Template;
  colourPickOpen: boolean;
  categoryFlat: { category: Category; depth: number }[];
  categoryTree: CategoryTreeNode[];
}>();

const emit = defineEmits<{
  close: [];
  askDelete: [];
  updateTopic: [topic: string];
  updateColour: [hex: string];
  updateCategoryIds: [ids: number[]];
  updateNote: [note: string | null];
  toggleColourPick: [];
  closeColourPick: [];
}>();

const router = useRouter();
const tagPickOpen = ref(false);
const tagFieldRef = ref<HTMLElement | null>(null);
const tagAddRef = ref<HTMLButtonElement | null>(null);
const tagPopTop = ref(0);
const pickExpanded = ref<Record<number, boolean>>({});

const selectedTags = computed(() =>
  props.template.category_ids
    .map((id) => props.categoryFlat.find((r) => r.category.id === id)?.category)
    .filter((c): c is Category => c != null),
);

function closeTagPick() {
  tagPickOpen.value = false;
}

function toggleTagPick() {
  if (!tagPickOpen.value) {
    emit("closeColourPick");
    // Pin the pop's top while open so wrapping chips don't shift it.
    tagPopTop.value = (tagFieldRef.value?.offsetHeight ?? 0) + 4;
  }
  tagPickOpen.value = !tagPickOpen.value;
}

function escapeTagPick() {
  const inPop = !!document.activeElement?.closest("[data-tag-pick]");
  closeTagPick();
  if (inPop) tagAddRef.value?.focus();
}

function persistTagIds(next: number[]) {
  emit("updateCategoryIds", next);
}

function removeTag(id: number) {
  persistTagIds(props.template.category_ids.filter((x) => x !== id));
}

function toggleTag(id: number) {
  if (props.template.category_ids.includes(id)) {
    persistTagIds(props.template.category_ids.filter((x) => x !== id));
    return;
  }
  persistTagIds([...props.template.category_ids, id]);
}

function isPickSelected(id: number): boolean {
  return props.template.category_ids.includes(id);
}

function isPickExpanded(id: number): boolean {
  return pickExpanded.value[id] !== false;
}

function togglePickExpand(id: number, e: Event) {
  e.stopPropagation();
  pickExpanded.value = {
    ...pickExpanded.value,
    [id]: !isPickExpanded(id),
  };
}

function pickRowStyle(): Record<string, string> {
  return {};
}

function onEditTags() {
  closeTagPick();
  void router.push("/library/categories");
}

function isTagPickToggle(el: EventTarget | null): boolean {
  return el instanceof Element && !!el.closest("[data-tag-pick-toggle]");
}

function onDocTagPickDown(e: PointerEvent) {
  if (!tagPickOpen.value) return;
  const t = e.target;
  if (t instanceof Element && t.closest("[data-tag-pick]")) return;
  if (isTagPickToggle(t)) return;
  closeTagPick();
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape" || !tagPickOpen.value) return;
  e.preventDefault();
  escapeTagPick();
}

watch(
  () => props.template.id,
  () => {
    closeTagPick();
    pickExpanded.value = {};
  },
);

watch(
  () => props.colourPickOpen,
  (open) => {
    if (open) closeTagPick();
  },
);

onMounted(() => {
  document.addEventListener("pointerdown", onDocTagPickDown, true);
  window.addEventListener("keydown", onKeydown);
});
onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocTagPickDown, true);
  window.removeEventListener("keydown", onKeydown);
});
</script>

<template>
  <div class="panel">
    <div class="chrome">
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        @click="emit('close')"
      >
        ×
      </button>
      <button
        type="button"
        class="icon-btn trash"
        aria-label="Delete template"
        @click="emit('askDelete')"
      >
        <svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true">
          <path
            d="M3.5 4h9M6.2 4V3.2h3.6V4M5.2 4.2l.5 8.3h4.6l.5-8.3"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>
    </div>
    <div class="field-row" data-name-row>
      <label class="inline name">
        Topic:
        <input
          class="inp"
          :value="template.topic"
          @change="
            emit('updateTopic', ($event.target as HTMLInputElement).value)
          "
        />
      </label>
    </div>
    <div class="field-row">
      <div class="inline colour" data-colour-pick>
        Colour:
        <button
          type="button"
          class="swatch-one"
          :style="{ background: template.colour }"
          @click="emit('toggleColourPick')"
        />
        <div v-if="colourPickOpen" class="swatches">
          <button
            v-for="hex in COLOUR_CYCLE"
            :key="hex"
            type="button"
            class="swatch"
            :style="{ background: hex }"
            @click="emit('updateColour', hex)"
          />
        </div>
      </div>
    </div>
    <div ref="tagFieldRef" class="field-block tag-field">
      <span class="lbl">Tag</span>
      <div class="cat-picks" aria-label="Tag">
        <span v-for="cat in selectedTags" :key="cat.id" class="cat-pick">
          <CategoryTag
            :name="cat.name"
            :colour="cat.colour"
            clearable
            @clear="removeTag(cat.id)"
          />
        </span>
        <button
          ref="tagAddRef"
          type="button"
          class="cat-add"
          data-tag-pick-toggle
          :aria-expanded="tagPickOpen"
          @click="toggleTagPick"
        >
          + Tags
        </button>
      </div>
      <div
        v-if="tagPickOpen"
        class="tag-pop"
        data-tag-pick
        :style="{ top: `${tagPopTop}px` }"
      >
        <div class="tag-pop-head">
          <span>Tags</span>
          <button type="button" class="tag-edit" @click="onEditTags">
            Edit tags
          </button>
        </div>
        <p v-if="categoryTree.length === 0" class="tag-empty">No tags yet.</p>
        <ul v-else class="tag-tree">
          <CategoryBranch
            v-for="node in categoryTree"
            :key="node.category.id"
            :node="node"
            :depth="0"
            :moving-id="null"
            :is-open="isPickSelected"
            :is-expanded="isPickExpanded"
            :row-style="pickRowStyle"
            pick-mode
            @toggle-expand="togglePickExpand"
            @pick="(c) => toggleTag(c.id)"
          />
        </ul>
      </div>
    </div>
    <div class="field-block field-note">
      <span class="lbl">Note</span>
      <AoNoteEditor
        :key="template.id"
        :model-value="template.note ?? ''"
        @update:model-value="
          emit('updateNote', $event.trim() ? $event : null)
        "
      />
    </div>
  </div>
</template>

<style scoped>
.panel {
  position: relative;
  width: 280px;
  max-width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 8px 10px 10px;
  background: var(--color-surface);
  box-shadow: 0 1px 4px color-mix(in srgb, var(--color-text) 18%, transparent);
  overflow: visible;
}
.chrome {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.icon-btn {
  width: 22px;
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  background: var(--color-surface);
  color: var(--color-text);
  cursor: pointer;
  font: inherit;
  line-height: 1;
  padding: 0;
}
.icon-btn.trash {
  color: #c53030;
}
.field-row {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  margin-bottom: 10px;
}
.field-block {
  font-size: 12px;
  margin-bottom: 10px;
}
.lbl {
  display: block;
  margin-bottom: 4px;
  color: var(--color-text);
}
.inline {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.inline.name {
  flex: 1 1 auto;
  min-width: 0;
}
.inline.colour {
  position: relative;
  flex: 0 0 auto;
}
.inp {
  flex: 1 1 auto;
  min-width: 0;
  width: 100%;
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 4px 6px;
  font: inherit;
}
.swatch-one {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  padding: 0;
  cursor: pointer;
}
.swatches {
  position: absolute;
  z-index: 6;
  top: calc(100% + 4px);
  left: 0;
  width: 10.5rem;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 16px color-mix(in srgb, var(--color-text) 12%, transparent);
}
.swatch {
  width: 18px;
  height: 18px;
  border: none;
  border-radius: 4px;
  cursor: pointer;
}
.cat-picks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.cat-pick,
.cat-add {
  border: none;
  background: transparent;
  padding: 0;
}
.cat-add {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  border: 1px dashed var(--color-border);
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-size: 12px;
  font-weight: 600;
}
.tag-field {
  position: relative;
}
.tag-pop {
  position: absolute;
  z-index: 12;
  left: 0;
  min-width: 100%;
  width: max(100%, 16rem);
  max-height: 18rem;
  overflow: auto;
  padding: 8px 8px 10px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 1px 4px color-mix(in srgb, var(--color-text) 18%, transparent);
}
.tag-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
.tag-edit {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: 6px;
  padding: 2px 7px;
  font: inherit;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0;
  text-transform: none;
  cursor: pointer;
}
.tag-empty {
  margin: 0;
  font-size: 12px;
  color: var(--color-text-muted);
}
.tag-tree {
  list-style: none;
  margin: 0;
  padding: 0 0 0 20px;
}
.field-note :deep(.ao-note-editor) {
  min-height: 8rem;
}
</style>
