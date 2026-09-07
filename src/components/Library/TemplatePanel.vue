<script setup lang="ts">
import AoNoteEditor from "../Editor/AoNoteEditor.vue";
import CategoryTag from "./CategoryTag.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import type { Template } from "../../lib/models/types";
import type { Category } from "../../lib/models/types";

defineProps<{
  template: Template;
  colourPickOpen: boolean;
  categoryFlat: { category: Category; depth: number }[];
}>();

const emit = defineEmits<{
  close: [];
  askDelete: [];
  updateTopic: [topic: string];
  updateColour: [hex: string];
  updateCategory: [id: number | null];
  updateNote: [note: string | null];
  toggleColourPick: [];
}>();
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
    <div class="field-block">
      <span class="lbl">Category</span>
      <div class="cat-picks" role="listbox" aria-label="Category">
        <button
          type="button"
          class="cat-none"
          :class="{ active: template.category_id == null }"
          role="option"
          :aria-selected="template.category_id == null"
          @click="emit('updateCategory', null)"
        >
          None
        </button>
        <button
          v-for="row in categoryFlat"
          :key="row.category.id"
          type="button"
          class="cat-pick"
          :class="`cat-pick--d${row.depth}`"
          role="option"
          :aria-selected="template.category_id === row.category.id"
          @click="emit('updateCategory', row.category.id)"
        >
          <CategoryTag
            :name="row.category.name"
            :colour="row.category.colour"
            :active="template.category_id === row.category.id"
          />
        </button>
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
.cat-pick {
  border: none;
  background: transparent;
  padding: 0;
  cursor: pointer;
}
.cat-pick--d1 {
  margin-left: 8px;
}
.cat-pick--d2 {
  margin-left: 16px;
}
.cat-none {
  display: inline-flex;
  align-items: center;
  padding: 0.1rem 0.5rem;
  border-radius: 999px;
  border: 1px dashed var(--color-border);
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.cat-none.active {
  border-style: solid;
  color: var(--color-text);
  box-shadow: 0 0 0 2px var(--color-surface), 0 0 0 4px var(--color-text);
}
.field-note :deep(.ao-note-editor) {
  min-height: 8rem;
}
</style>
