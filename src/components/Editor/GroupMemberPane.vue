<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { pendingFieldSave } from "../../composables/pendingFieldSave";
import DeleteButton from "../ui/DeleteButton.vue";
import TagPicker from "../ui/TagPicker.vue";
import ActivityBand from "./ActivityBand.vue";
import MetroLine from "./MetroLine.vue";
import { useToasts } from "../../composables/useToasts";
import AoNoteEditor from "./AoNoteEditor.vue";
import { useCategories } from "../../composables/useCategories";
import { formatRelStamp } from "../../lib/timeline/relAxis";
import { useTemplates } from "../../composables/useTemplates";
import { memberTiming } from "../../lib/timeline/group";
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
  show: [];
}>();

const { templates } = useTemplates();
const templateOptions = computed(() => templates.value.map(t => ({ key: t.uuid, label: t.topic, swatch: t.colour })));
const trashReach = ref(0);
const { show } = useToasts();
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

async function onSaveTemplate() {
  await flushPending();
  try {
    saveError.value = null;
    const saved = await saveAsTemplate(props.member.id);
    show({ kind: "success", title: "Saved as Template", description: saved.topic });
  } catch (e) {
    showSaveError(e, "Save as Template failed");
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

function onTopicInput(value: string) {
  topic.value = value;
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
  setTiming(props.member.offset_min, 30);
}

function setTiming(start: number, duration: number) {
  const timing = memberTiming(start, duration);
  if (!timing) {
    saveError.value = "Use whole minutes from 0h through Day 7. End must follow start.";
    return;
  }
  void persist(timing);
}

function changeTime(field: "start" | "duration" | "end", event: Event) {
  const input = event.target as HTMLInputElement;
  const value = input.valueAsNumber;
  const { offset_min: start, duration_min: duration } = props.member;
  input.value = String({ start, end: start + duration, duration }[field]);
  if (field === "start") setTiming(value, duration);
  else setTiming(start, field === "end" ? value - start : value);
}

async function applyTemplate(uuid: string) {
  const template = templates.value.find(t => t.uuid === uuid);
  if (!template) return;
  await flushPending();
  topic.value = template.topic;
  colour.value = template.colour;
  categoryIds.value = [...template.category_ids];
  await persist({ topic: topic.value, colour: colour.value, category_ids: categoryIds.value });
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
    <ActivityBand :topic="topic" :colour="colour" :kind="isDot ? 'Dot' : 'Line'" :locked="false" :folded="false"
      :template-options="templateOptions" :trash-reach="trashReach" @update:topic="onTopicInput"
      @pick-colour="onColourPick" @pick-template="applyTemplate" @show="emit('show')" @close="emit('close')">
      <template #delete>
        <DeleteButton look="on-colour" label="Delete member" within=".member-pane" align="end"
          @open="(_open, reach) => trashReach = reach" @confirm="confirmDeleteAction" />
      </template>
    </ActivityBand>
    <p v-if="saveError" role="alert" class="error-line">{{ saveError }}</p>
    <div class="body">
      <MetroLine :colour="colour" :end="isDot ? 'none' : 'ring'">
        <template v-for="(value, field) in { start: member.offset_min, duration: member.duration_min, end: member.offset_min + member.duration_min }"
          :key="field" #[field]>
          <label class="station" :class="{ duration: field === 'duration' }">
            <span class="label">{{ field }} (min)</span>
            <input class="input" type="number" min="0" step="1" :value="value" :aria-label="field + ' in minutes'"
              @change="changeTime(field, $event)" @keydown.enter="($event.target as HTMLInputElement).blur()" />
            <span class="stamp">{{ formatRelStamp(value) }}</span>
          </label>
        </template>
        <template #tags>
          <TagPicker ref="tagPicker" class="field" :model-value="categoryIds" @update:model-value="persistTagIds">
            <template #label><span class="label">Tags</span></template>
          </TagPicker>
        </template>
        <template #kind>
          <span class="label">Kind</span>
          <div class="kind-switches">
            <button type="button" class="kind-switch" :class="{ on: !isDot }" @click="onLine">Line</button>
            <button type="button" class="kind-switch" :class="{ on: isDot }" @click="onDot">Dot</button>
          </div>
        </template>
        <template #note>
          <span class="label">Note</span>
          <AoNoteEditor :model-value="note" @update:model-value="onNoteMarkdown" />
        </template>
        <template #hint>
          <button type="button" class="btn-bank" @click="onSaveTemplate">Save as Template</button>
        </template>
      </MetroLine>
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
  background: var(--color-surface);
}

.error-line { margin: var(--u-1) var(--pad); }
.body { min-height: 0; overflow: auto; scrollbar-width: thin; }
.kind-switches { display: flex; gap: var(--gap); }
.station { display: grid; grid-template-columns: minmax(0, 1fr) 1fr; align-items: center; gap: 0 var(--gap); }
.station .label { grid-column: 1 / -1; line-height: var(--u-3); }
.station .input { min-width: 0; width: 100%; padding: 0 var(--u-1); height: calc(5 * var(--unit)); font-size: var(--size-title); font-weight: 700; }
.duration .input { font-size: var(--size-body); height: var(--control-h); }
.stamp {
  margin: 0;
  font-size: var(--size-body);
  font-variant-numeric: tabular-nums;
  color: var(--color-text);
}

</style>
