<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import CategoryBranch from "../Library/CategoryBranch.vue";
import CategoryTag from "../Library/CategoryTag.vue";
import AoNoteEditor from "./AoNoteEditor.vue";
import { useCategories } from "../../composables/useCategories";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import { formatRelStamp } from "../../lib/timeline/relAxis";
import { updateMember, softDeleteMember } from "../../lib/db/groups";
import { insertTemplate } from "../../lib/db/templates";
import { useTemplates } from "../../composables/useTemplates";
import type { GroupTemplateMember } from "../../lib/models/types";

const props = defineProps<{
  member: GroupTemplateMember;
}>();

const emit = defineEmits<{
  refresh: [];
  deleted: [id: number];
  close: [];
}>();

const router = useRouter();
const { load: loadCategories, flat: categoryFlat, tree: categoryTree } =
  useCategories();
const { refresh: refreshTemplates } = useTemplates();

const topic = ref("");
const note = ref("");
const colour = ref("");
const categoryIds = ref<number[]>([]);
const tagPickOpen = ref(false);
const tagFieldRef = ref<HTMLElement | null>(null);
const tagAddRef = ref<HTMLButtonElement | null>(null);
const tagPopTop = ref(0);
const pickExpanded = ref<Record<number, boolean>>({});
const saveError = ref<string | null>(null);
const confirmDelete = ref(false);
let topicTimer: ReturnType<typeof setTimeout> | null = null;
let noteTimer: ReturnType<typeof setTimeout> | null = null;
let syncing = false;

const isDot = computed(() => props.member.duration_min < 0.01);

const selectedTags = computed(() =>
  categoryIds.value
    .map((id) => categoryFlat.value.find((r) => r.category.id === id)?.category)
    .filter((c): c is NonNullable<typeof c> => c != null),
);

function clearTimers() {
  if (topicTimer) {
    clearTimeout(topicTimer);
    topicTimer = null;
  }
  if (noteTimer) {
    clearTimeout(noteTimer);
    noteTimer = null;
  }
}

function hydrate() {
  syncing = true;
  topic.value = props.member.topic;
  note.value = props.member.note ?? "";
  colour.value = props.member.colour;
  categoryIds.value = [...props.member.category_ids];
  tagPickOpen.value = false;
  saveError.value = null;
  confirmDelete.value = false;
  syncing = false;
}

watch(
  () => props.member.id,
  () => {
    clearTimers();
    hydrate();
  },
  { immediate: true },
);

watch(
  () => props.member,
  () => {
    if (syncing) return;
    if (document.activeElement?.closest?.(".member-pane")) return;
    hydrate();
  },
  { deep: true },
);

async function flushPending() {
  if (topicTimer) {
    clearTimeout(topicTimer);
    topicTimer = null;
    await persist({ topic: topic.value.trim() || "untitled" });
  }
  if (noteTimer) {
    clearTimeout(noteTimer);
    noteTimer = null;
    const md = note.value;
    await persist({ note: md.trim() ? md : null });
  }
}

async function onSaveToBank() {
  await flushPending();
  try {
    saveError.value = null;
    await insertTemplate({
      uuid: crypto.randomUUID(),
      colour: colour.value,
      topic: topic.value.trim() || "untitled",
      note: note.value.trim() ? note.value : null,
      category_id: categoryIds.value[0] ?? null,
      category_ids: [...categoryIds.value],
      updated_at: new Date().toISOString(),
      deleted_at: null,
    });
    await refreshTemplates();
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e);
    console.error("Save to bank failed", e);
  }
}

async function persist(patch: {
  topic?: string;
  colour?: string;
  note?: string | null;
  offset_min?: number;
  duration_min?: number;
  category_ids?: number[];
}) {
  try {
    saveError.value = null;
    await updateMember(props.member.id, patch);
    emit("refresh");
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e);
    console.error("Member save failed", e);
  }
}

function onTopicInput() {
  if (syncing) return;
  if (topicTimer) clearTimeout(topicTimer);
  topicTimer = setTimeout(() => {
    void persist({ topic: topic.value.trim() || "untitled" });
  }, 200);
}

function onNoteMarkdown(md: string) {
  note.value = md;
  if (syncing) return;
  if (noteTimer) clearTimeout(noteTimer);
  noteTimer = setTimeout(() => {
    void persist({ note: md.trim() ? md : null });
  }, 200);
}

function onColourPick(hex: string) {
  colour.value = hex;
  void persist({ colour: hex });
}

function persistTagIds(next: number[]) {
  categoryIds.value = next;
  void persist({ category_ids: next });
}

function removeTag(id: number) {
  persistTagIds(categoryIds.value.filter((x) => x !== id));
}

function toggleTag(id: number) {
  if (categoryIds.value.includes(id)) {
    persistTagIds(categoryIds.value.filter((x) => x !== id));
    return;
  }
  persistTagIds([...categoryIds.value, id]);
}

function isPickSelected(id: number): boolean {
  return categoryIds.value.includes(id);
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

function closeTagPick() {
  tagPickOpen.value = false;
}

function toggleTagPick() {
  // Pin the pop's top while open so wrapping chips don't shift it.
  if (!tagPickOpen.value) tagPopTop.value = (tagFieldRef.value?.offsetHeight ?? 0) + 4;
  tagPickOpen.value = !tagPickOpen.value;
}

function escapeTagPick() {
  const inPop = !!document.activeElement?.closest("[data-tag-pick]");
  closeTagPick();
  if (inPop) tagAddRef.value?.focus();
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

function onDot() {
  if (isDot.value) return;
  void persist({ duration_min: 0 });
}

function onLine() {
  if (!isDot.value) return;
  void persist({ duration_min: 30 });
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    if (tagPickOpen.value) {
      e.preventDefault();
      escapeTagPick();
      return;
    }
    if (confirmDelete.value) {
      e.preventDefault();
      confirmDelete.value = false;
      return;
    }
    e.preventDefault();
    emit("close");
  }
}

onMounted(() => {
  void loadCategories();
  window.addEventListener("keydown", onKeydown);
  document.addEventListener("pointerdown", onDocTagPickDown, true);
});

onUnmounted(() => {
  clearTimers();
  window.removeEventListener("keydown", onKeydown);
  document.removeEventListener("pointerdown", onDocTagPickDown, true);
});

async function confirmDeleteAction() {
  confirmDelete.value = false;
  const id = props.member.id;
  await softDeleteMember(id);
  emit("deleted", id);
}
</script>

<template>
  <aside class="member-pane" aria-label="Member properties">
    <header class="editor-head">
      <div class="editor-title">
        <span class="eyebrow">Member</span>
        <span class="kind">{{ isDot ? "Dot" : "Line" }}</span>
      </div>
      <button
        type="button"
        class="icon-btn"
        title="Close (Esc)"
        aria-label="Close editor"
        @click="emit('close')"
      >
        ✕
      </button>
    </header>

    <div class="editor-body">
      <label class="field">
        <span class="label">Topic</span>
        <input
          v-model="topic"
          type="text"
          class="input"
          autocomplete="off"
          spellcheck="true"
          @input="onTopicInput"
        />
      </label>

      <div class="field">
        <span class="label">Colour</span>
        <div class="swatches" role="listbox" aria-label="Colour">
          <button
            v-for="hex in COLOUR_CYCLE"
            :key="hex"
            type="button"
            class="swatch"
            :class="{ active: colour.toLowerCase() === hex.toLowerCase() }"
            :style="{ background: hex }"
            :title="hex"
            :aria-label="`Colour ${hex}`"
            role="option"
            @click="onColourPick(hex)"
          />
        </div>
      </div>

      <div ref="tagFieldRef" class="field tag-field">
        <span class="label">Tag</span>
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

      <div class="field">
        <span class="label">Note</span>
        <AoNoteEditor :model-value="note" @update:model-value="onNoteMarkdown" />
      </div>

      <div class="field">
        <span class="label">Offset</span>
        <p class="stamp">{{ formatRelStamp(member.offset_min) }}</p>
      </div>
      <div class="field">
        <span class="label">Duration</span>
        <p class="stamp">{{ formatRelStamp(member.duration_min) }}</p>
      </div>

      <div class="kind-switches">
        <button
          type="button"
          class="kind-switch"
          :class="{ on: !isDot }"
          @click="onLine"
        >
          Line
        </button>
        <button
          type="button"
          class="kind-switch"
          :class="{ on: isDot }"
          @click="onDot"
        >
          Dot
        </button>
      </div>

      <p v-if="saveError" class="error">{{ saveError }}</p>
      <p class="hint">Changes save automatically. Esc closes.</p>

      <button type="button" class="btn-bank" @click="onSaveToBank">
        Save to bank
      </button>

      <div class="danger-zone">
        <button type="button" class="btn-danger" @click="confirmDelete = true">
          Delete member
        </button>
      </div>
    </div>

    <div v-if="confirmDelete" class="overlay" role="dialog">
      <div class="dialog">
        <h3>Delete this member?</h3>
        <div class="dialog-actions">
          <button type="button" class="btn-secondary" @click="confirmDelete = false">
            Cancel
          </button>
          <button type="button" class="btn-danger" @click="confirmDeleteAction">
            Delete
          </button>
        </div>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.member-pane {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--color-bg);
}
.editor-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--color-border);
  flex: 0 0 auto;
}
.editor-title {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.eyebrow {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}
.kind {
  font-size: 14px;
  font-weight: 600;
  color: var(--color-text);
}
.icon-btn {
  width: 28px;
  height: 28px;
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  border-radius: var(--radius-sm);
  cursor: pointer;
  color: var(--color-text);
  line-height: 1;
}
.editor-body {
  padding: var(--space-4);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  flex: 1;
  min-height: 0;
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  min-width: 0;
}
.kind-switches {
  display: flex;
  gap: 8px;
}
.kind-switch {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text-muted);
  border-radius: 999px;
  padding: 4px 10px;
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
}
.kind-switch.on {
  border-color: var(--color-accent);
  background: color-mix(in srgb, var(--color-accent) 16%, var(--color-surface));
  color: var(--color-text);
}
.label {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}
.stamp {
  margin: 0;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  color: var(--color-text);
}
.input {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
}
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.swatch {
  width: 24px;
  height: 24px;
  border-radius: var(--radius-sm);
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
}
.swatch.active {
  border-color: var(--color-text);
  box-shadow: 0 0 0 2px var(--color-surface);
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
  right: 0;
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
.error {
  margin: 0;
  font-size: 12px;
  color: var(--timeline-now);
}
.hint {
  margin: 0;
  font-size: 11px;
  color: var(--color-text-muted);
}
.btn-bank {
  width: 100%;
  margin-top: var(--space-3);
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.danger-zone {
  margin-top: auto;
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
}
.btn-danger {
  width: 100%;
  border: 1px solid #c53030;
  background: #fff5f5;
  color: #c53030;
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.btn-secondary {
  border: 1px solid var(--color-border);
  background: var(--color-surface);
  color: var(--color-text);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
.overlay {
  position: absolute;
  inset: 0;
  background: color-mix(in srgb, var(--color-text) 28%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
  z-index: 20;
}
.dialog {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  padding: var(--space-4);
  max-width: 20rem;
}
.dialog h3 {
  margin: 0 0 var(--space-3);
  font-size: 15px;
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
