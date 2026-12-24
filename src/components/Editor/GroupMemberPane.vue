<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { pendingFieldSave } from "../../composables/pendingFieldSave";
import DeleteButton from "../ui/DeleteButton.vue";
import TagPicker from "../ui/TagPicker.vue";
import Icon from "../ui/Icon.vue";
import AoNoteEditor from "./AoNoteEditor.vue";
import { useCategories } from "../../composables/useCategories";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import { formatRelStamp } from "../../lib/timeline/relAxis";
import { GROUP_MAX_ABS_MIN } from "../../lib/timeline/group";
import { useGroupMembers } from "../../composables/useGroupMembers";
import { deleteMember } from "../../composables/deleteActivity";
import { closeHistoryBurst, groupHistory } from "../../composables/canvasHistory";
import { useCanvasHistory } from "../../composables/useCanvasHistory";
import { endSession } from "../../composables/positionSession";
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
  saveAsTemplate,
  saveError,
  showSaveError,
} = useGroupMembers();

const topic = ref("");
const note = ref("");
const colour = ref("");
const categoryIds = ref<number[]>([]);
const tagPicker = ref<InstanceType<typeof TagPicker> | null>(null);
const topicSave = pendingFieldSave(saveTopic);
const noteSave = pendingFieldSave(saveNote);
let syncing = false;

const isDot = computed(() => props.member.duration_min < 0.01);

function clearTimers() {
  topicSave.cancel();
  noteSave.cancel();
}

function hydrate() {
  syncing = true;
  topic.value = props.member.topic;
  note.value = props.member.note ?? "";
  colour.value = props.member.colour;
  categoryIds.value = [...props.member.category_ids];
  tagPicker.value?.close();
  saveError.value = null;
  syncing = false;
}

watch(
  () => props.member.id,
  () => {
    closeHistoryBurst(groupHistory(props.member.group_id)); // a field's burst ends with its member (V3.4 T63 Q5)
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
  const topicWrite = topicSave.flush();
  if (topicWrite) await topicWrite;
  const noteWrite = noteSave.flush();
  if (noteWrite) await noteWrite;
}

/** The last save in flight, so a field's burst closes after it lands (V3.4 T63 Q5). */
let lastSave: Promise<unknown> = Promise.resolve();

/** The first press or focus in the pane ends the canvas's position session (V3.4 T68 rule 5). */
function leaveCanvas() {
  void endSession();
}

/** Save pending fields before closing this member's typing burst. */
async function onFocusOut() {
  const group = props.member.group_id;
  await Promise.all([lastSave, flushPending()]);
  closeHistoryBurst(groupHistory(group));
}

// An undo, redo or jump may have changed this member: show it as stored (V3.4 T63 Q9).
watch(useCanvasHistory().revision, () => hydrate());

async function onSaveToBank() {
  await flushPending();
  try {
    saveError.value = null;
    await saveAsTemplate(props.member.id);
  } catch (e) {
    showSaveError(e, "Save to bank failed");
  }
}

async function persist(
  patch: {
    topic?: string;
    colour?: string;
    note?: string | null;
    offset_min?: number;
    duration_min?: number;
    category_ids?: number[];
  },
  mergeKey?: string,
) {
  const write = (async () => {
    try {
      saveError.value = null;
      await updateMember(props.member.id, patch, { mergeKey });
    } catch (e) {
      showSaveError(e, "Member save failed");
    }
  })();
  lastSave = write;
  await write;
}

function saveTopic() {
  return persist({ topic: topic.value.trim() || "untitled" }, `topic:${props.member.id}`);
}

function saveNote(md = note.value) {
  return persist({ note: md.trim() ? md : null }, `note:${props.member.id}`);
}

function onTopicInput() {
  if (!syncing) topicSave.schedule();
}

function onNoteMarkdown(md: string) {
  note.value = md;
  if (!syncing) noteSave.schedule(() => saveNote(md));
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
  if (props.member.offset_min >= GROUP_MAX_ABS_MIN) {
    saveError.value = "Move the Dot earlier to leave room for a Line.";
    return;
  }
  void persist({ duration_min: 30 });
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === "Escape") {
    if (tagPicker.value?.isOpen) {
      e.preventDefault();
      tagPicker.value.escape();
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

/** The trash's tick (T57): the member goes, a toast says so, the pane closes. */
async function confirmDeleteAction() {
  const id = props.member.id;
  try {
    await deleteMember(id);
  } catch (e) {
    showSaveError(e, "Member delete failed");
    return;
  }
  emit("deleted", id);
}
</script>

<template>
  <aside
    class="member-pane"
    aria-label="Member properties"
    @focusout="onFocusOut"
    @pointerdown.capture="leaveCanvas"
    @focusin="leaveCanvas"
  >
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
        <Icon name="close" />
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

      <p v-if="saveError" class="error error-line">{{ saveError }}</p>
      <p class="hint">Changes save automatically. Esc closes.</p>

      <button type="button" class="btn-bank" @click="onSaveToBank">
        Save to bank
      </button>

      <div class="danger-zone">
        <DeleteButton label="Delete member" @confirm="confirmDeleteAction" />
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

.stamp {
  margin: 0;
  font-size: var(--size-body);
  font-variant-numeric: tabular-nums;
  color: var(--color-text);
}

</style>
