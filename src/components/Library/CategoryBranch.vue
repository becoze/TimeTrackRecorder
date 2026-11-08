<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import CategoryBranch from "./CategoryBranch.vue";
import CategoryTag from "./CategoryTag.vue";
import Chevron from "../ui/Chevron.vue";
import LibraryRow from "./LibraryRow.vue";
import type { CategoryTreeNode } from "../../lib/categories/nest";
import type { Category } from "../../lib/models/types";
import {
  SPRING_DIRECT,
  SpringValue,
  prefersReducedMotion,
  runSpringFrameLoop,
} from "../../lib/timeline/spring";

const SLIDE_PX = 18;

const props = withDefaults(
  defineProps<{
    node: CategoryTreeNode;
    depth: number;
    movingId: number | null;
    isOpen: (id: number) => boolean;
    isExpanded: (id: number) => boolean;
    /** Library drag styling per row; the tag picker passes none. */
    rowStyle?: (id: number) => Record<string, string>;
    pickMode?: boolean;
    usageLabel?: (id: number) => string;
  }>(),
  { pickMode: false },
);

const emit = defineEmits<{
  toggleExpand: [id: number, e: Event];
  togglePanel: [cat: Category];
  tagPointerDown: [cat: Category, e: PointerEvent];
  /** ↑ / ↓ on a tag's grip: one place among its siblings (V3.4 T55). */
  nudge: [cat: Category, dir: 1 | -1];
  pick: [cat: Category];
}>();

function onTagClick(cat: Category) {
  if (props.pickMode) emit("pick", cat);
  else emit("togglePanel", cat);
}

const expanded = computed(() => props.isExpanded(props.node.category.id));
const kidsRef = ref<HTMLElement | null>(null);
const clipH = ref<number | null>(expanded.value ? null : 0);
const fade = ref(expanded.value ? 1 : 0);
const slideY = ref(expanded.value ? 0 : -SLIDE_PX);

const spring = new SpringValue(expanded.value ? 1 : 0, SPRING_DIRECT);
let stopLoop: (() => void) | null = null;
let painted = false;

function instant(): boolean {
  return prefersReducedMotion() || props.movingId != null;
}

function paint() {
  const t = spring.value;
  const contentH = kidsRef.value?.scrollHeight ?? 0;
  fade.value = Math.min(1, Math.max(0, t));
  slideY.value = (1 - fade.value) * -SLIDE_PX;
  if (spring.atRest && spring.target >= 1) {
    clipH.value = null;
  } else {
    clipH.value = Math.max(0, t * contentH);
  }
}

function go(open: boolean, jump: boolean) {
  const target = open ? 1 : 0;
  if (jump) {
    stopLoop?.();
    stopLoop = null;
    spring.jump(target);
    paint();
    return;
  }
  spring.setTarget(target);
  if (spring.atRest) {
    paint();
    return;
  }
  paint();
  if (!stopLoop) {
    stopLoop = runSpringFrameLoop([spring], () => {
      paint();
      if (spring.atRest) {
        stopLoop?.();
        stopLoop = null;
      }
    });
  }
}

onMounted(() => {
  if (props.node.children.length) go(expanded.value, true);
  painted = true;
});

watch(
  [expanded, () => props.movingId],
  ([open, id], [, prevId]) => {
    if (!painted || !props.node.children.length) return;
    go(open, instant() || id != null || prevId != null);
  },
);

onUnmounted(() => {
  stopLoop?.();
  stopLoop = null;
});

const clipStyle = computed(() =>
  clipH.value == null ? undefined : { height: `${clipH.value}px` },
);
const kidsStyle = computed(() => ({
  opacity: String(fade.value),
  transform: `translateY(${slideY.value}px)`,
}));
</script>

<template>
  <li
    class="branch"
    :class="{
      open: isOpen(node.category.id),
      moving: movingId === node.category.id,
    }"
  >
    <LibraryRow
      class="tag-row"
      data-cat-row
      :data-cat-id="node.category.id"
      :data-cat-depth="depth"
      :style="rowStyle?.(node.category.id)"
      :open="isOpen(node.category.id)"
      :grip="!pickMode"
      :fill="!pickMode"
      :grip-label="`Move ${node.category.name}`"
      @grip-down="(e) => emit('tagPointerDown', node.category, e)"
      @nudge="(dir) => emit('nudge', node.category, dir)"
    >
      <button
        v-if="node.children.length"
        type="button"
        class="chev"
        :aria-expanded="isExpanded(node.category.id)"
        :aria-label="`${isExpanded(node.category.id) ? 'Collapse' : 'Expand'} ${node.category.name}`"
        @click="emit('toggleExpand', node.category.id, $event)"
      >
        <Chevron :dir="isExpanded(node.category.id) ? 'down' : 'right'" />
      </button>
      <button
        type="button"
        class="tag-btn"
        :aria-pressed="pickMode ? isOpen(node.category.id) : undefined"
        @click="onTagClick(node.category)"
      >
        <CategoryTag
          :name="node.category.name"
          :colour="node.category.colour"
          :active="pickMode && isOpen(node.category.id)"
        />
      </button>
      <template v-if="usageLabel" #stat>{{ usageLabel(node.category.id) }}</template>
    </LibraryRow>
    <div
      v-if="node.children.length"
      class="kids-clip"
      :style="clipStyle"
      :inert="!expanded"
    >
      <ul ref="kidsRef" class="kids" :style="kidsStyle">
        <CategoryBranch
          v-for="child in node.children"
          :key="child.category.id"
          :node="child"
          :depth="depth + 1"
          :moving-id="movingId"
          :is-open="isOpen"
          :is-expanded="isExpanded"
          :row-style="rowStyle"
          :pick-mode="pickMode"
          :usage-label="usageLabel"
          @toggle-expand="(id, e) => emit('toggleExpand', id, e)"
          @toggle-panel="(c) => emit('togglePanel', c)"
          @tag-pointer-down="(c, e) => emit('tagPointerDown', c, e)"
          @nudge="(c, dir) => emit('nudge', c, dir)"
          @pick="(c) => emit('pick', c)"
        />
      </ul>
    </div>
  </li>
</template>

<style scoped>
.branch {
  --tag-gutter: var(--u-2);
  --tag-row-mid: calc(var(--u-4) / 2); /* the row's middle (V3.4 T55 Q6: content centred) */
  list-style: none;
}
.branch.moving .tag-row {
  visibility: hidden;
}
/* The row itself is LibraryRow: 32 on the grid lines, the chip centred in it (V3.4 T55 Q6). */
.chev,
.tag-btn {
  border: none;
  background: transparent;
  cursor: pointer;
  font: inherit;
  padding: 0;
}
.chev {
  position: absolute;
  left: calc(var(--tag-gutter) * -1);
  top: 0;
  z-index: 1;
  width: var(--tag-gutter);
  height: var(--u-4);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--color-text);
  font-size: var(--size-section);
}
.tag-btn {
  min-width: 0;
  max-width: 100%;
}
/* Clips the expand / collapse slide; the 3px margin lets a first child's active ring (3px outside
   its chip) show past the top edge (V3.4 T54). */
.kids-clip {
  overflow: clip;
  overflow-clip-margin: 3px;
}
.kids {
  position: relative;
  margin: 0;
  padding: 0 0 0 var(--tag-gutter);
  list-style: none;
}
.kids > .branch {
  position: relative;
}
.kids > .branch::before,
.kids > .branch::after {
  content: "";
  position: absolute;
  left: calc(var(--tag-gutter) / -2);
  z-index: 0;
  pointer-events: none;
  border-color: var(--color-border);
}
.kids > .branch::before {
  top: var(--tag-row-mid);
  width: calc(var(--tag-gutter) / 2);
  border-top: 1px solid var(--color-border);
}
.kids > .branch::after {
  top: 0;
  bottom: 0;
  border-left: 1px solid var(--color-border);
}
.kids > .branch:last-child::after {
  bottom: auto;
  height: var(--tag-row-mid);
}
</style>
