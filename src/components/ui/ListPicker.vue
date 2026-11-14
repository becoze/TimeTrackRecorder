<script setup lang="ts">
// The list picker (V3.4 T56; Inputs, beside TimePicker and DatePicker): a field with a prompt and a
// chevron that grows down, at its own width, into rows to pick from (the date picker's growth). It
// is an action, not a value (Q3): a click or Enter on a row emits `pick` and folds back to the
// prompt; Esc, a click outside or Tab pick nothing (Q4). Focus stays on the field, a select-only
// combobox (Q7). Rules: lib/input/listPicker.ts; the shell: composables/usePickerShell.ts.
import { computed, nextTick, onBeforeUnmount, ref, useId } from "vue";
import Icon from "./Icon.vue";
import type { IconName } from "./iconSet";
import PickerFrame from "./PickerFrame.vue";
import { clippingArea, usePickerShell } from "../../composables/usePickerShell";
import { boxShift } from "../../lib/layout/floatBox";
import {
  isTypeKey,
  keepInView,
  LIST_ROW_PX,
  openIndex,
  stepIndex,
  TYPE_AHEAD_IDLE,
  typeAhead,
  visibleRows,
  type TypeAhead,
} from "../../lib/input/listPicker";

export interface ListOption {
  key: string;
  label: string;
  /** A colour shown as a dot before the label. */
  swatch?: string;
  /** A glyph in place of the swatch, for a row that is not one of the items (Blank, T56 Q14). */
  icon?: IconName;
  /** Grey text at the right. */
  hint?: string;
  /** A 1px Line rule under the row, parting it from the rows below. */
  rule?: boolean;
}

/** Progress settles within a thousandth (the shell's springs). */
const REST = 0.001;
/** The space under the last row (one grid unit). */
const FOOT_PX = 8;

const props = withDefaults(
  defineProps<{
    /** Names the picker for screen readers ("Template"). */
    label: string;
    /** The Grey text in the field ("Apply a template"). */
    prompt: string;
    options: readonly ListOption[];
    disabled?: boolean;
    /** `field` (a 32px field), or `on-colour` (a 24px chip on an activity's colour, V3.4 T59 Q8). */
    look?: "field" | "on-colour";
  }>(),
  { disabled: false, look: "field" },
);

/** The field's row: 32px, or the chip's 24px on a colour. */
const fieldRow = props.look === "on-colour" ? 24 : LIST_ROW_PX;

const emit = defineEmits<{ pick: [key: string] }>();

const frame = ref<InstanceType<typeof PickerFrame> | null>(null);
const root = computed(() => frame.value?.root ?? null);
const fieldEl = ref<HTMLElement | null>(null);
const listEl = ref<HTMLElement | null>(null);
const listId = useId();

const isOpen = ref(false);
const active = ref(-1);
let typed: TypeAhead = TYPE_AHEAD_IDLE;

const shell = usePickerShell<never>({ root, hit: fieldEl, fields: [], close });

const rows = computed(() => visibleRows(props.options.length));
const height = computed(() => rows.value * LIST_ROW_PX + FOOT_PX);
const shift = ref(0);
const style = computed(() => ({
  ...shell.style.value,
  "--shift-y": `${shift.value}px`,
  "--list-h": `${height.value}px`,
  "--list-rows": String(rows.value),
}));
/** The rows stay while the box folds, so it closes full rather than empty. */
const shown = computed(() => isOpen.value || shell.motion.grow > REST);
const optionId = (i: number) => `${listId}-${i}`;

function measureShift() {
  if (!root.value) return;
  const box = fieldRow + height.value;
  shift.value = boxShift(root.value.getBoundingClientRect(), clippingArea(root.value), box);
}

function setActive(i: number, scroll: boolean) {
  active.value = i;
  if (!scroll) return;
  void nextTick(() => {
    if (listEl.value) listEl.value.scrollTop = keepInView(i, listEl.value.scrollTop, rows.value);
  });
}

function open(start: number) {
  if (props.disabled || props.options.length === 0) return;
  shell.begin();
  typed = TYPE_AHEAD_IDLE;
  isOpen.value = true;
  measureShift();
  shell.moveTo("open");
  void nextTick(() => {
    if (listEl.value) listEl.value.scrollTop = 0;
    setActive(start, true);
  });
}

/** Every close picks nothing: the shell's "confirm" is a click or Tab outside (Q4). */
function close(_how: "confirm" | "cancel", refocus: boolean) {
  if (!isOpen.value) return;
  isOpen.value = false;
  active.value = -1;
  shell.end(refocus);
}

function apply(i: number) {
  const option = props.options[i];
  close("cancel", true);
  if (option) emit("pick", option.key);
}

function runTypeAhead(key: string): number | null {
  const labels = props.options.map((o) => o.label);
  const hit = typeAhead(typed, key, performance.now(), labels, active.value);
  typed = hit.state;
  return hit.index;
}

function onHover(i: number) {
  if (active.value !== i) setActive(i, false);
}

function onClick() {
  if (isOpen.value) close("cancel", false);
  else open(-1);
}

function onRestKey(e: KeyboardEvent) {
  const start = openIndex(e.key, props.options.length);
  if (start !== null) {
    e.preventDefault();
    open(start);
    return;
  }
  if (!isTypeKey(e) || e.key === " ") return;
  e.preventDefault();
  const hit = runTypeAhead(e.key);
  const kept = typed;
  open(hit ?? 0);
  typed = kept;
}

function onOpenKey(e: KeyboardEvent) {
  if (e.key === "Enter") {
    e.preventDefault();
    if (active.value >= 0) apply(active.value);
    else close("cancel", true);
    return;
  }
  if (e.key === "Tab") {
    close("cancel", false);
    return;
  }
  if (shell.onKey(e)) return;
  const step = stepIndex(active.value, e.key, props.options.length);
  if (step !== null) {
    e.preventDefault();
    setActive(step, true);
    return;
  }
  if (!isTypeKey(e)) return;
  e.preventDefault();
  const hit = runTypeAhead(e.key);
  if (hit !== null) setActive(hit, true);
}

function onKeydown(e: KeyboardEvent) {
  if (props.disabled) return;
  if (isOpen.value) onOpenKey(e);
  else onRestKey(e);
}

onBeforeUnmount(() => shell.stop());
</script>

<template>
  <PickerFrame
    ref="frame"
    class="lp"
    :class="{ 'lp--on-colour': look === 'on-colour' }"
    :label="label"
    :raised="shell.motion.grow > REST"
    :muted="disabled"
    :style="style"
  >
    <div
      ref="fieldEl"
      class="lp__field"
      :class="{ 'lp__field--off': disabled }"
      role="combobox"
      :tabindex="disabled ? undefined : 0"
      :aria-label="label"
      aria-haspopup="listbox"
      :aria-expanded="isOpen"
      :aria-controls="listId"
      :aria-disabled="disabled || undefined"
      :aria-activedescendant="isOpen && active >= 0 ? optionId(active) : undefined"
      @click="onClick"
      @keydown="onKeydown"
    >
      <span class="lp__prompt">{{ prompt }}</span>
      <span v-if="!disabled" class="lp__chev" aria-hidden="true"><Icon name="chevron" /></span>
    </div>
    <template v-if="look === 'on-colour'" #sizer><span class="lp__sizer">{{ prompt }}</span></template>
    <template #below>
      <ul
        v-if="shown"
        :id="listId"
        ref="listEl"
        class="list lp__list"
        role="listbox"
        :aria-label="label"
        @mousedown.prevent
      >
        <li
          v-for="(option, i) in options"
          :id="optionId(i)"
          :key="option.key"
          class="row lp__row"
          :class="{ 'lp__row--active': i === active, 'lp__row--rule': option.rule }"
          role="option"
          :aria-selected="i === active"
          :title="option.label"
          @pointermove="onHover(i)"
          @click="apply(i)"
        >
          <span v-if="option.icon" class="lp__mark" aria-hidden="true"><Icon :name="option.icon" /></span>
          <span v-else-if="option.swatch" class="swatch" :style="{ background: option.swatch }" />
          <span class="topic">{{ option.label }}</span>
          <span v-if="option.hint" class="lp__hint">{{ option.hint }}</span>
        </li>
      </ul>
    </template>
  </PickerFrame>
</template>

<style scoped src="../../styles/shared/rows.css"></style>

<style scoped>
/* Geometry (Q6): the box keeps the field's width and grows down by the rows on show (six at most,
   then they scroll) and a foot; it moves up by --shift-y only to stay inside its pane. */
.lp {
  --box-top: calc(var(--grow) * var(--shift-y));
  --box-height: calc(var(--picker-row, var(--u-4)) + var(--list-h) * var(--grow));
}
.lp__field {
  position: relative;
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
  display: flex;
  align-items: center;
  gap: var(--u-1);
  padding-left: var(--u-1);
  cursor: pointer;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  outline-offset: -2px;
}
.lp__field--off {
  cursor: default;
}
.lp__prompt {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-muted);
}
/* The chevron turns with the box (D7): on its spring, so reduced motion makes it instant too. */
.lp__chev {
  flex: none;
  display: grid;
  place-items: center;
  width: var(--u-4);
  height: var(--u-4);
  transform: rotate(calc(var(--grow) * 180deg));
}
/* The rows (Q6): under the field, fading in as the box grows; Base on the highlighted row. */
.lp__list {
  position: absolute;
  left: var(--u-1);
  right: var(--u-1);
  top: var(--picker-row, var(--u-4));
  height: calc(var(--list-rows) * var(--u-4));
  overflow-y: auto;
  opacity: var(--grow);
}
.lp__list::-webkit-scrollbar {
  width: var(--scrollbar-w);
}
.lp__list::-webkit-scrollbar-thumb {
  background: var(--color-text-muted);
  border-radius: 999px;
}
.lp__row {
  position: relative;
  height: var(--u-4);
  align-items: center;
  padding: 0 var(--u-1);
}
.lp__row:hover {
  background: none;
}
.lp__row--active,
.lp__row--active:hover {
  background: var(--color-bg);
}
/* A row that is not an item (Blank, Q14): a glyph where the swatch goes, a Grey hint at the right,
   and an open 1px Line rule along its foot, inside its 32px so the rows stay on the grid. */
.lp__mark {
  flex: none;
  display: grid;
  place-items: center;
  width: var(--u-2);
  height: var(--u-2);
}
.lp__hint {
  flex: none;
  color: var(--color-text-muted);
  white-space: nowrap;
}
.lp__row--rule::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 1px;
  background: var(--color-border);
}
/* On an activity's colour (T59 Q8): a 24px chip filled with the band's text colour at 16% (28% on
   hover), its prompt and chevron in that colour; open, the box outgrows the chip to 256px from its
   left edge and is the usual Paper surface, its text the app's own. */
.lp.lp--on-colour {
  --picker-row: var(--u-3);
  --picker-fill: var(--on-fill);
  --box-right: auto;
  --box-width: calc(100% + (var(--u-4) * 8 - 100%) * var(--grow));
  width: max-content;
  font-weight: 700;
}
.lp__sizer {
  display: inline-block;
  padding-left: var(--u-1);
  padding-right: calc(var(--u-3) + var(--u-1));
}
.lp.lp--on-colour:hover {
  --picker-fill: var(--on-fill-hover);
}
.lp--on-colour .lp__prompt {
  flex: none;
  color: color-mix(in srgb, var(--on) calc((1 - var(--grow)) * 100%), var(--color-text-muted));
}
.lp--on-colour .lp__chev {
  width: var(--u-3);
  height: var(--u-3);
  color: color-mix(in srgb, var(--on) calc((1 - var(--grow)) * 100%), var(--color-text));
}
.lp--on-colour .lp__list {
  color: var(--color-text);
  font-weight: 400;
}
</style>

