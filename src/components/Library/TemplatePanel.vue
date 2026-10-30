<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import AoNoteEditor from "../Editor/AoNoteEditor.vue";
import TagPicker from "../ui/TagPicker.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import type { Template } from "../../lib/models/types";

const props = defineProps<{
  template: Template;
  colourPickOpen: boolean;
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

const tagPicker = ref<InstanceType<typeof TagPicker> | null>(null);

function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape" || !tagPicker.value?.isOpen) return;
  e.preventDefault();
  tagPicker.value.escape();
}

watch(
  () => props.colourPickOpen,
  (open) => {
    if (open) tagPicker.value?.close();
  },
);

onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => window.removeEventListener("keydown", onKeydown));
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
    <TagPicker
      ref="tagPicker"
      class="field-block"
      :model-value="template.category_ids"
      :reset-key="template.id"
      @update:model-value="emit('updateCategoryIds', $event)"
      @open="emit('closeColourPick')"
    >
      <template #label><span class="lbl">Tag</span></template>
    </TagPicker>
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

<style scoped src="../../styles/shared/panel.css"></style>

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

.field-block {
  font-size: var(--size-body);
  margin-bottom: 10px;
}
.lbl {
  display: block;
  margin-bottom: 4px;
  color: var(--color-text);
}

/* This editor's tag pop is at least 16rem wide (TagPicker's default spans the field). */
.tag-field :deep(.tag-pop) {
  right: auto;
  min-width: 100%;
  width: max(100%, 16rem);
}
.field-note :deep(.ao-note-editor) {
  min-height: 8rem;
}
</style>
