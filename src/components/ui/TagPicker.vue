<script setup lang="ts">
// One tag picker for the activity, member and template editors (V3.3 T44): chips, "+ Tags",
// the tag tree pop-up, "Edit tags" and click-away. The host passes the tag ids, its wrapper
// class and label, and keeps its own Esc order by asking `isOpen` / `escape()` first.
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import CategoryBranch from "../Library/CategoryBranch.vue";
import CategoryTag from "../Library/CategoryTag.vue";
import Icon from "./Icon.vue";
import { useCategories } from "../../composables/useCategories";
import { vGridAnchor } from "../../composables/gridPlacement";

const props = defineProps<{
  /** Selected tag ids, in pick order. */
  modelValue: number[];
  /** Locked (activity editor: plan members) — no chip ×, no "+ Tags". */
  disabled?: boolean;
  /** Changing it (switching item) closes the pop. */
  resetKey?: unknown;
}>();

const emit = defineEmits<{
  "update:modelValue": [ids: number[]];
  /** The pop is opening (the template editor closes its colour picker). */
  open: [];
}>();

const router = useRouter();
const { flat: categoryFlat, tree: categoryTree } = useCategories();
const isOpen = ref(false);
const addRef = ref<HTMLButtonElement | null>(null);
/** Tree branches the user collapsed (kept across items). */
const expanded = ref<Record<number, boolean>>({});

const selectedTags = computed(() =>
  props.modelValue
    .map((id) => categoryFlat.value.find((r) => r.category.id === id)?.category)
    .filter((c): c is NonNullable<typeof c> => c != null),
);

function removeTag(id: number) {
  emit("update:modelValue", props.modelValue.filter((x) => x !== id));
}

function toggleTag(id: number) {
  if (props.modelValue.includes(id)) {
    emit("update:modelValue", props.modelValue.filter((x) => x !== id));
    return;
  }
  emit("update:modelValue", [...props.modelValue, id]);
}

function isSelected(id: number): boolean {
  return props.modelValue.includes(id);
}

function isExpanded(id: number): boolean {
  return expanded.value[id] !== false;
}

function toggleExpand(id: number, e: Event) {
  e.stopPropagation();
  expanded.value = { ...expanded.value, [id]: !isExpanded(id) };
}

function close() {
  isOpen.value = false;
}

function toggle() {
  if (props.disabled) return;
  if (!isOpen.value) {
    emit("open");
  }
  isOpen.value = !isOpen.value;
}

/** Esc: close, and give focus back to "+ Tags" if it was inside the pop. */
function escape() {
  const inPop = !!document.activeElement?.closest("[data-tag-pick]");
  close();
  if (inPop) addRef.value?.focus();
}

function onEditTags() {
  close();
  void router.push("/library/categories");
}

function onDocPointerDown(e: PointerEvent) {
  if (!isOpen.value) return;
  const t = e.target;
  if (t instanceof Element && (t.closest("[data-tag-pick]") || t.closest("[data-tag-pick-toggle]"))) return;
  close();
}

watch(
  () => props.resetKey,
  () => close(),
);

onMounted(() => document.addEventListener("pointerdown", onDocPointerDown, true));
onUnmounted(() => document.removeEventListener("pointerdown", onDocPointerDown, true));

defineExpose({ isOpen, escape, close });
</script>

<template>
  <div class="tag-field">
    <slot name="label" />
    <div class="cat-picks" aria-label="Tag">
      <span v-for="cat in selectedTags" :key="cat.id" class="cat-pick">
        <CategoryTag :name="cat.name" :colour="cat.colour" :clearable="!disabled" @clear="removeTag(cat.id)" />
      </span>
      <button
        ref="addRef"
        type="button"
        class="cat-add"
        data-tag-pick-toggle
        :disabled="disabled"
        :aria-expanded="isOpen"
        @click="toggle"
      >
        <Icon name="plus" />Tags
      </button>
    </div>
    <!-- Placed once on open (and on resize), so chips that wrap while it is open don't shift it. -->
    <div v-if="isOpen" v-grid-anchor="{ align: 'start' }" class="tag-pop surface-float" data-tag-pick>
      <div class="tag-pop-head">
        <span>Tags</span>
        <button type="button" class="tag-edit" @click="onEditTags">Edit tags</button>
      </div>
      <p v-if="categoryTree.length === 0" class="tag-empty">No tags yet.</p>
      <ul v-else class="tag-tree">
        <CategoryBranch
          v-for="node in categoryTree"
          :key="node.category.id"
          :node="node"
          :depth="0"
          :moving-id="null"
          :is-open="isSelected"
          :is-expanded="isExpanded"
          pick-mode
          @toggle-expand="toggleExpand"
          @pick="(c) => toggleTag(c.id)"
        />
      </ul>
    </div>
  </div>
</template>

<style scoped>
.cat-picks {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--u-1);
}

.cat-pick,
.cat-add {
  border: none;
  background: transparent;
  padding: 0;
}

.cat-add {
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: var(--u-1);
  height: var(--control-h);
  padding: 0 var(--u-1);
  border-radius: 999px;
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-size: var(--size-body);
  font-weight: 700;
}

.cat-add:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.tag-field {
  position: relative;
}

.tag-pop {
  position: absolute;
  z-index: 12;
  width: 100%;
  max-height: 18rem;
  overflow: auto;
  padding: var(--u-1);
}

/* Thin scrollbar like the other lists; its track stops short of the rounded corners (T24 CHK-1).
   WebKit rules only: the standard scrollbar-width / -color would switch them off. */
.tag-pop::-webkit-scrollbar {
  width: 4px;
}
.tag-pop::-webkit-scrollbar-thumb {
  background: var(--color-text-muted);
  border-radius: 999px;
}
.tag-pop::-webkit-scrollbar-track {
  margin-block: calc(var(--radius-block) / 2);
}

.tag-pop-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--u-1);
  margin-bottom: var(--u-1);
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  line-height: var(--lh-label);
}

.tag-edit {
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: var(--radius-control);
  padding: 0 var(--u-1);
  font: inherit;
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: 0;
  text-transform: none;
  cursor: pointer;
  corner-shape: var(--corner-shape);
}

.tag-empty {
  margin: 0;
  font-size: var(--size-body);
  color: var(--color-text-muted);
}

.tag-tree {
  list-style: none;
  margin: 0;
  padding: 0 0 0 var(--u-2);
}
</style>
