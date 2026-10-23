<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import TagPicker from "../ui/TagPicker.vue";
import AoNoteEditor from "./AoNoteEditor.vue";
import { useCategories } from "../../composables/useCategories";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import { formatRelStamp } from "../../lib/timeline/relAxis";
import { useGroupMembers } from "../../composables/useGroupMembers";
import type { GroupTemplateMember } from "../../lib/models/types";

const props = defineProps<{
  member: GroupTemplateMember;
}>();

const emit = defineEmits<{
  deleted: [id: number];
  close: [];
}>();

const { load: loadCategories } = useCategories();
const {
  update: updateMember,
  remove: removeMember,
  saveAsTemplate,
  saveError,
  showSaveError,
} = useGroupMembers();

const topic = ref("");
const note = ref("");
const colour = ref("");
const categoryIds = ref<number[]>([]);
const tagPicker = ref<InstanceType<typeof TagPicker> | null>(null);
const confirmDelete = ref(false);
let topicTimer: ReturnType<typeof setTimeout> | null = null;
let noteTimer: ReturnType<typeof setTimeout> | null = null;
let syncing = false;

const isDot = computed(() => props.member.duration_min < 0.01);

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
  tagPicker.value?.close();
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
    await saveAsTemplate(props.member.id);
  } catch (e) {
    showSaveError(e, "Save to bank failed");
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
  } catch (e) {
    showSaveError(e, "Member save failed");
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
    if (tagPicker.value?.isOpen) {
      e.preventDefault();
      tagPicker.value.escape();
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
});

onUnmounted(() => {
  clearTimers();
  window.removeEventListener("keydown", onKeydown);
});

async function confirmDeleteAction() {
  confirmDelete.value = false;
  const id = props.member.id;
  try {
    await removeMember(id);
  } catch (e) {
    showSaveError(e, "Member delete failed");
    return;
  }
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

      <TagPicker ref="tagPicker" class="field" :model-value="categoryIds" @update:model-value="persistTagIds">
        <template #label><span class="label">Tag</span></template>
      </TagPicker>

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

<style scoped src="../../styles/shared/editor.css"></style>

<style scoped>
.member-pane {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  background: var(--color-bg);
}

.kind-switches {
  display: flex;
  gap: 8px;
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
