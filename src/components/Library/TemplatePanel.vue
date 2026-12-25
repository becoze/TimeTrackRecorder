<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import AoNoteEditor from "../Editor/AoNoteEditor.vue";
import Icon from "../ui/Icon.vue";
import DeleteButton from "../ui/DeleteButton.vue";
import { vGridAnchor, vGridBlock } from "../../composables/gridPlacement";
import TagPicker from "../ui/TagPicker.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import type { Template } from "../../lib/models/types";

const props = defineProps<{
  template: Template;
  colourPickOpen: boolean;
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
  toggleColourPick: [];
  closeColourPick: [];
}>();

function changeDuration(input: HTMLInputElement) {
  if (input.reportValidity()) emit("updateDuration", input.value ? input.valueAsNumber : null);
  else input.value = String(props.template.duration_min ?? "");
}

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
  <div v-grid-block class="panel">
    <div class="chrome">
      <button
        type="button"
        class="icon-btn"
        aria-label="Close"
        @click="emit('close')"
      >
        <Icon name="close" />
      </button>
      <button class="btn primary" type="button" @click="emit('makeGroup')">Create Group</button>
      <button class="btn" type="button" @click="emit('duplicate')">Duplicate</button>
      <DeleteButton label="Delete template" within=".panel" @confirm="emit('delete')" />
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
        <div v-if="colourPickOpen" v-grid-anchor="{ align: 'start' }" class="swatches surface-float">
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
    <div class="field-row">
      <label class="inline name">Default duration
        <input class="inp" type="number" min="1" max="10080" step="1" placeholder="Optional"
          :value="template.duration_min ?? ''" @change="changeDuration($event.target as HTMLInputElement)" /> min
      </label>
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
      <AoNoteEditor :key="template.id" v-model="note" />
    </div>
  </div>
</template>

<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped src="../../styles/shared/panel.css"></style>

<style scoped>
.panel {
  overflow: visible;
}

.field-block {
  font-size: var(--size-body);
  margin-bottom: var(--u-1);
}
.lbl {
  display: block;
  margin-bottom: var(--u-1);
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
