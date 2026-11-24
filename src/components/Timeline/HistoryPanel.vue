<script setup lang="ts">
// The history panel (V3.4 T63 Q14–Q19, Q24–Q26), after Photoshop's History panel: "Start", then
// every kept step oldest first. The current row is highlighted, applied steps read in Ink, undone ones
// in a light Grey; a click or Enter on a row jumps there in one write. A new step's row comes in as a
// toast does (from one row-height above, fading). It floats under its toggle and stays open while
// the canvas is used; Esc closes it only with focus inside.
import { computed, nextTick, onMounted, ref, watch } from "vue";
import AoMark from "../ui/AoMark.vue";
import { useCanvasHistory } from "../../composables/useCanvasHistory";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { toastMotionCssVars } from "../../lib/motion/toastMotion";
import { nameText, type StepName } from "../../lib/history/stepName";

const props = defineProps<{ historyKey: string }>();
const emit = defineEmits<{ close: [] }>();

const H = useCanvasHistory();
const { effectiveReduce } = useReduceMotion();
/** The toast card's fade-in, for a new row (T63 update). */
const motionVars = toastMotionCssVars();
const listComp = ref<{ $el: HTMLElement } | null>(null);

const history = computed(() => H.historyOf(props.historyKey));
const rows = computed(() =>
  history.value.entries.map((e, i) => ({
    id: e.id,
    target: i + 1,
    name: e.value.name,
    text: nameText(e.value.name),
    skipped: H.skipped.get(e.id) ?? 0,
  })),
);
const error = computed(() => H.errors.get(props.historyKey) ?? null);

function rowClass(target: number) {
  const cursor = history.value.cursor;
  return { "row--current": target === cursor, "row--undone": target > cursor };
}

function parts(name: StepName) {
  return name.map((p, i) => (typeof p === "string" ? { key: i, text: p } : { key: i, ao: p.ao }));
}

function jump(target: number) {
  void H.moveTo(props.historyKey, target);
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  e.stopPropagation();
  emit("close");
}

function showCurrent() {
  void nextTick(() => listComp.value?.$el.querySelector(".row--current")?.scrollIntoView({ block: "nearest" }));
}

watch(() => [history.value.cursor, history.value.entries.length], showCurrent);
onMounted(showCurrent);
</script>

<template>
  <section class="history-panel surface-float" aria-label="Undo history" :style="motionVars" @keydown="onKeydown">
    <TransitionGroup ref="listComp" tag="ol" name="toast" class="list list-pop" :css="!effectiveReduce">
      <li key="start">
        <button type="button" class="row" :class="rowClass(0)" title="Before the oldest kept step" @click="jump(0)">
          <span class="name">Start</span>
        </button>
      </li>
      <li v-for="row in rows" :key="row.id">
        <button type="button" class="row" :class="rowClass(row.target)" :title="row.text" @click="jump(row.target)">
          <span class="name">
            <template v-for="part in parts(row.name)" :key="part.key">
              <template v-if="part.ao">
                <AoMark class="mark" :kind="part.ao.kind" :colour="part.ao.colour" />{{ part.ao.topic }}
              </template>
              <template v-else>{{ part.text }}</template>
            </template>
          </span>
        </button>
        <p v-if="row.skipped > 0" class="skip error-line">{{ row.skipped }} skipped: changed since</p>
      </li>
    </TransitionGroup>
    <p v-if="error" class="error error-line">{{ error }}</p>
  </section>
</template>

<style scoped src="../../styles/shared/popover-list.css"></style>
<style scoped src="../../styles/shared/toast-card.css"></style>
<style scoped>
/* 18 squares wide; 8 rows of 32px, then it scrolls (Q25, changed in the T63 update). */
.history-panel {
  position: absolute;
  top: calc(100% + var(--u-1));
  right: 0;
  z-index: 8;
  width: 288px;
  padding: var(--u-1);
}

/* The list pop-ups' scroller (popover-list.css), at this panel's size. */
.list {
  list-style: none;
  margin: 0;
  overflow-y: auto;
}

.list-pop {
  width: auto;
  max-height: calc(8 * var(--u-4));
  padding: 0;
}

.row {
  display: flex;
  align-items: center;
  width: 100%;
  height: var(--u-4);
  padding: 0 var(--u-1);
  border: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: transparent;
  color: var(--color-text);
  font: inherit;
  font-size: var(--size-body);
  line-height: var(--lh-body);
  text-align: left;
  cursor: pointer;
}

/* Row hover and the current row are Base (style.md §5); AoMark's holes follow the fill. */
.row:hover,
.row--current {
  --color-surface: var(--color-zebra);
  background: var(--color-zebra);
}

.row--current {
  font-weight: 700;
}

/* Undone steps fade back: Grey mixed halfway toward the panel's Paper, the mark likewise (T63 update). */
.row--undone {
  color: color-mix(in srgb, var(--color-text-muted) 50%, var(--color-surface));
}

.row--undone .mark {
  opacity: 0.5;
}

/* A new step's row comes in as a toast card does (toast-card.css), one row-height down, fading; rows
   the cap pushes up glide. Rows that go (redo steps dropped) leave at once. */
.toast-leave-active {
  transition: none;
}

.name {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.mark {
  display: inline-block;
  vertical-align: -3px;
  margin-right: var(--u-1);
}

.skip {
  margin: 0 0 var(--u-1) var(--u-1);
}

.error {
  margin: var(--u-1) 0 0;
}
</style>
