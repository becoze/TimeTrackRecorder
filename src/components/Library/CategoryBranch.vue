<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import CategoryBranch from "./CategoryBranch.vue";
import CategoryTag from "./CategoryTag.vue";
import Chevron from "../ui/Chevron.vue";
import LibraryRow from "./LibraryRow.vue";
import type { CategoryTreeNode } from "../../lib/categories/nest";
import type { tagUsage } from "../../lib/categories/usage";
import type { Category } from "../../lib/models/types";
import { GAP_PX } from "../../lib/layout/grid";
import {
  SPRING_DIRECT,
  SpringValue,
  prefersReducedMotion,
  runSpringFrameLoop,
} from "../../lib/timeline/spring";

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
    usage?: ReturnType<typeof tagUsage>;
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

const own = computed(() => props.usage?.own[props.node.category.id] ?? 0);
const nested = computed(() => props.usage?.family[props.node.category.id] ?? own.value);
const expanded = computed(() => props.isExpanded(props.node.category.id));
const slide = props.pickMode ? 18 : GAP_PX;
const kidsRef = ref<HTMLElement | null>(null);
const clipH = ref<number | null>(expanded.value ? null : 0);
const fade = ref(expanded.value ? 1 : 0);
const slideY = ref(expanded.value ? 0 : -slide);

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
  slideY.value = (1 - fade.value) * -slide;
  if (spring.atRest && spring.target >= 1) {
    clipH.value = null;
  } else {
    clipH.value = (props.pickMode ? Math.max(0, t) : fade.value) * contentH;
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
    :style="pickMode ? undefined : { '--tag-depth': depth, '--branch-open': fade }"
    :class="{
      'library-tag': !pickMode,
      parent: node.children.length > 0,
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
        <Chevron :dir="expanded ? 'down' : 'right'"
          :style="pickMode ? undefined : { transform: `rotate(${(fade - 1) * 90}deg)`, transition: 'none' }" />
      </button>
      <button
        type="button"
        class="tag-btn"
        :aria-pressed="pickMode ? isOpen(node.category.id) : undefined"
        :aria-expanded="pickMode ? undefined : isOpen(node.category.id)"
        :aria-description="usage && `${own} on tag · ${nested} with nested`"
        @click="onTagClick(node.category)"
      >
        <CategoryTag
          :name="node.category.name"
          :colour="node.category.colour"
          :active="pickMode && isOpen(node.category.id)"
        />
      </button>
      <template v-if="usage" #stat>
        <span class="counts" aria-hidden="true">
          <span>{{ own }}</span>
          <span class="count-label"><span> on tag</span><span> direct</span></span>
          <span> · {{ nested }}</span>
          <span class="count-label"><span> with nested</span><span> total</span></span>
        </span>
      </template>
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
          :usage="usage"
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
  --tag-row-mid: calc(var(--library-row, var(--u-4)) / 2); /* the row's middle (V3.4 T55 Q6: content centred) */
  list-style: none;
}
.branch.moving .tag-row {
  visibility: hidden;
}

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
  height: var(--library-row, var(--u-4));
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

/* Only the Library has a second line. Align the controls and arms with the chip. */
.library-tag {
  --tag-row-mid: calc(var(--gap) + var(--control-h) / 2);
  --tool-top: calc(var(--tag-row-mid) - var(--u-2));
}
.library-tag > .tag-row {
  --row-start: calc(-1 * var(--tag-depth) * var(--tag-gutter));
  padding: 0 0 0 var(--u-4);
  align-items: flex-start;
  isolation: isolate;
  background: transparent;
}
.library-tag > .tag-row :deep(.lib-row__body) { padding-top: var(--gap); }
.library-tag > .tag-row :deep(.lib-row__grip),
.library-tag > .tag-row .chev {
  z-index: 1;
  width: var(--u-4);
  height: var(--u-4);
  margin-top: var(--tool-top);
}
.library-tag > .tag-row .chev {
  top: 0;
  left: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.library-tag > .tag-row .chev:hover,
.library-tag > .tag-row :deep(.lib-row__grip:hover) { background: var(--color-border); }
/* Keep the chip above the stretched target so its own hover area still works. */
.library-tag > .tag-row :deep(.cat-tag) { position: relative; max-width: min(100%, 11rem); }
/* Stretch the native button's hit area without changing the chip box used for dragging. */
.library-tag > .tag-row .tag-btn::before {
  content: "";
  position: absolute;
  inset: 0 0 0 var(--row-start);
}
.library-tag > .tag-row .tag-btn:focus-visible { outline: none; }
.library-tag > .tag-row .tag-btn:focus-visible::before {
  outline: 2px solid var(--color-mark);
  outline-offset: -2px;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.library-tag > .tag-row :deep(.lib-row__stat) {
  container-type: inline-size;
  pointer-events: none;
  margin-right: calc(-1 * var(--u-4));
}
/* Only the words change width. The first number stays put and the dot travels with the total. */
.counts { display: flex; white-space: pre; }
.count-label {
  display: grid;
  grid-template-columns: 0fr;
  overflow: hidden;
  opacity: 0;
  transform: translateX(-0.2em);
  transition:
    grid-template-columns var(--ed-fade-ms) var(--ed-ease),
    transform var(--ed-fade-ms) var(--ed-ease),
    opacity calc(var(--ed-fade-ms) / 2) var(--ed-ease);
}
/* The trailing words already travel with the total. Leave their full width available. */
.count-label:last-child { grid-template-columns: 1fr; }
.count-label > span { min-width: 0; }
.count-label > :last-child { display: none; }
.tag-row:is(:hover, :has(:focus-visible), .lib-row--open) .count-label {
  grid-template-columns: 1fr;
  opacity: 1;
  transform: none;
  transition-duration: var(--ed-grow-ms);
  transition-timing-function: var(--ed-ease), var(--ed-ease), ease;
}
@container (width < 152px) {
  .count-label > :first-child { display: none; }
  .count-label > :last-child { display: block; }
}

/* The highlight fills the list width, while the row box still measures its indent. */
.library-tag > .kids-clip { overflow: visible clip; }
.library-tag > .tag-row:is(:hover, .lib-row--open)::before {
  content: "";
  position: absolute;
  inset: 0 0 0 var(--row-start);
  z-index: -1;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: var(--color-bg);
}
/* Start the spine below the arrow. Leave a gap before each chip or nested arrow. */
.library-tag.parent > .tag-row::after {
  content: "";
  position: absolute;
  top: var(--u-4);
  bottom: 0;
  left: var(--tag-gutter);
  border-left: 1px solid var(--color-border);
  opacity: var(--branch-open);
  pointer-events: none;
}
.kids > .library-tag::before,
.kids > .library-tag::after {
  left: 0;
  z-index: 1;
}
.kids > .library-tag::before { width: var(--u-3); }
.kids > .library-tag.parent::before { width: var(--gap); }
.kids > .library-tag:last-child::before {
  top: 0;
  height: calc(var(--tag-row-mid) + 1px);
  border-top: none;
  border-left: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  border-bottom-left-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.kids > .library-tag:last-child::after { display: none; }
</style>
