<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
import AoNoteEditor from "../Editor/AoNoteEditor.vue";
import Icon from "../ui/Icon.vue";
import DeleteButton from "../ui/DeleteButton.vue";
import ActivityBand from "../Editor/ActivityBand.vue";
import MetroLine from "../Editor/MetroLine.vue";
import DurationPicker from "../ui/DurationPicker.vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { editorMotionCssVars } from "../../lib/motion/editorMotion";
import { notePreview } from "../../lib/timeline/notePreview";
import TagPicker from "../ui/TagPicker.vue";
import type { Template } from "../../lib/models/types";

defineProps<{
  template: Template;
}>();
const note = defineModel<string>("note", { required: true });

const emit = defineEmits<{
  close: [];
  makeGroup: [];
  duplicate: [];
  updateDuration: [value: number | null];
  delete: [];
  updateTopic: [topic: string];
  updateColour: [hex: string];
  updateCategoryIds: [ids: number[]];
}>();

const { effectiveReduce } = useReduceMotion();
const noting = ref(false);
const trashReach = ref(0);
const tagPicker = ref<InstanceType<typeof TagPicker>>();
function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  if (tagPicker.value?.isOpen) tagPicker.value.escape();
  else if (noting.value) noting.value = false;
  else emit("close");
  e.preventDefault();
}
onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div class="panel" :style="editorMotionCssVars(effectiveReduce)">
    <ActivityBand :topic="template.topic" :colour="template.colour" kind="Template" :locked="false"
      :folded="noting" :trash-reach="trashReach" @commit="emit('updateTopic', $event)"
      @pick-colour="emit('updateColour', $event)" @close="emit('close')">
      <template #actions>
        <button class="btn icon" aria-label="Duplicate" title="Duplicate" @click="emit('duplicate')"><Icon name="copy" /></button>
      </template>
      <template #delete>
        <DeleteButton label="Delete template" within=".panel" look="on-colour" align="end"
          @open="(_open, reach) => trashReach = reach" @confirm="emit('delete')" />
      </template>
    </ActivityBand>
    <div class="fields">
      <div class="properties panel-scroll" :inert="noting || undefined">
        <MetroLine :colour="template.colour" end="none">
          <template #start>
            <span class="label">Default duration · optional</span>
            <DurationPicker label="Default duration" :minutes="template.duration_min ?? null" nullable station
              @change="emit('updateDuration', $event)" @clear="emit('updateDuration', null)" />
          </template>
          <template #tags>
            <TagPicker ref="tagPicker" :model-value="template.category_ids" :reset-key="template.id"
              @update:model-value="emit('updateCategoryIds', $event)">
              <template #label><span class="label">Tags</span></template>
            </TagPicker>
          </template>
          <template #note>
            <span class="label">Note</span>
            <p class="note-preview">{{ notePreview(note) || "Write a note…" }}</p>
            <button class="btn note-open" @click="noting = true">Open note <Icon name="chevron" class="up" /></button>
          </template>
          <template #hint>
            <button class="btn emphasis" type="button" @click="emit('makeGroup')"><Icon name="plus" />Create Group</button>
          </template>
        </MetroLine>
      </div>
      <section class="note-sheet" :class="{ on: noting }" aria-label="Note" :inert="!noting || undefined">
        <div class="sheet-head">
          <strong>Note</strong>
          <button class="btn" @click="noting = false">Fold <Icon name="chevron" /></button>
        </div>
        <div class="sheet-body panel-scroll"><AoNoteEditor v-model="note" fill /></div>
      </section>
    </div>
  </div>
</template>

<style scoped src="../../styles/shared/actions.css"></style>
<style scoped src="../../styles/shared/note-sheet.css"></style>
<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  width: min(100%, 504px);
  height: min(100%, 648px);
  min-height: 0;
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  background: var(--color-surface);
  font-size: var(--size-body);
  overflow: hidden;
}
@media (max-height: 620px) { .band { --control-h: var(--u-4); } }
.fields { position: relative; min-height: 0; flex: 1; overflow: hidden; --band-h: 0px; }
.properties { height: 100%; overflow: auto; }
.label { display: block; font-weight: 700; line-height: var(--control-h); }
.band { --control-h: var(--action-h); }
.band .icon { color: var(--on); background: var(--on-fill); }
.band .icon:hover { background: var(--on-fill-hover); }
.note-open { padding: 0; }
</style>
