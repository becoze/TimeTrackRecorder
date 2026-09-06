<script setup lang="ts">
import CategoryBranch from "./CategoryBranch.vue";
import CategoryTag from "./CategoryTag.vue";
import Chevron from "../ui/Chevron.vue";
import type { CategoryTreeNode } from "../../lib/categories/nest";
import type { Category } from "../../lib/models/types";

defineProps<{
  node: CategoryTreeNode;
  depth: number;
  movingId: number | null;
  isOpen: (id: number) => boolean;
  isExpanded: (id: number) => boolean;
  rowStyle: (id: number) => Record<string, string>;
}>();

const emit = defineEmits<{
  toggleExpand: [id: number, e: Event];
  togglePanel: [cat: Category];
  tagPointerDown: [cat: Category, e: PointerEvent];
}>();
</script>

<template>
  <li
    class="branch"
    :class="{
      open: isOpen(node.category.id),
      moving: movingId === node.category.id,
    }"
  >
    <div
      class="tag-row"
      data-cat-row
      :data-cat-id="node.category.id"
      :data-cat-depth="depth"
      :style="rowStyle(node.category.id)"
    >
      <button
        v-if="node.children.length"
        type="button"
        class="chev"
        :aria-expanded="isExpanded(node.category.id)"
        @click="emit('toggleExpand', node.category.id, $event)"
      >
        <Chevron :dir="isExpanded(node.category.id) ? 'down' : 'right'" />
      </button>
      <span v-else class="chev-spacer" />
      <button
        type="button"
        class="tag-btn"
        @click="emit('togglePanel', node.category)"
      >
        <CategoryTag
          :name="node.category.name"
          :colour="node.category.colour"
          :active="isOpen(node.category.id)"
        />
      </button>
      <button
        type="button"
        class="grip"
        aria-label="Drag to reorder"
        @pointerdown.stop="emit('tagPointerDown', node.category, $event)"
      >
        <i /><i /><i /><i /><i /><i />
      </button>
    </div>
    <ul v-if="isExpanded(node.category.id) && node.children.length" class="kids">
      <CategoryBranch
        v-for="child in node.children"
        :key="child.category.id"
        :node="child"
        :depth="depth + 1"
        :moving-id="movingId"
        :is-open="isOpen"
        :is-expanded="isExpanded"
        :row-style="rowStyle"
        @toggle-expand="(id, e) => emit('toggleExpand', id, e)"
        @toggle-panel="(c) => emit('togglePanel', c)"
        @tag-pointer-down="(c, e) => emit('tagPointerDown', c, e)"
      />
    </ul>
  </li>
</template>

<style scoped>
.branch {
  list-style: none;
}
.branch.moving .tag-row {
  visibility: hidden;
}
.tag-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 42px;
}
.chev,
.tag-btn,
.grip {
  border: none;
  background: transparent;
  cursor: pointer;
  font: inherit;
  padding: 0;
}
.chev {
  width: 1.2rem;
  height: 1.2rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text);
  font-size: 20px;
}
.chev-spacer {
  width: 1.2rem;
  display: inline-block;
}
.tag-btn {
  min-width: 0;
  max-width: calc(100% - 2.6rem);
}
.grip {
  display: grid;
  grid-template-columns: 3px 3px;
  gap: 2px;
  padding: 5px 4px;
  cursor: grab;
  flex: 0 0 auto;
}
.grip i {
  width: 3px;
  height: 3px;
  border-radius: 999px;
  background: var(--color-text-muted);
}
.kids {
  position: relative;
  margin: 0 0 0 0.55rem;
  padding: 0 0 0 0.9rem;
  list-style: none;
}
.kids > .branch {
  position: relative;
}
.kids > .branch::before {
  content: "";
  position: absolute;
  left: -0.9rem;
  top: 1rem;
  width: 0.85rem;
  border-top: 2px solid var(--color-border);
}
.kids > .branch::after {
  content: "";
  position: absolute;
  left: -0.9rem;
  top: 0;
  bottom: 0;
  border-left: 2px solid var(--color-border);
}
.kids > .branch:last-child::after {
  bottom: auto;
  height: 1rem;
}
</style>
