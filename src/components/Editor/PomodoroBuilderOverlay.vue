<script setup lang="ts">
import { ref } from "vue";
import PopoverShell from "../ui/PopoverShell.vue";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";
import {
  buildPomodoroRows,
  pomodoroFits,
  type PomodoroDraft,
} from "../../lib/timeline/planMath";

const props = defineProps<{
  appendAt: number;
  fail: string | null;
}>();

const emit = defineEmits<{
  close: [];
  create: [draft: PomodoroDraft];
}>();

const workMin = ref(25);
const breakMin = ref(5);
const cycles = ref(4);
const lastBreak = ref(false);
const focusTopic = ref("Focus");
const breakTopic = ref("Break");
const focusColour = ref<string>(COLOUR_CYCLE[13]); // Royal blue
const breakColour = ref<string>(COLOUR_CYCLE[7]); // Light green
const nextTarget = ref<"focus" | "break">("focus");
const localError = ref<string | null>(null);

function sameColour(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

function markFor(hex: string): string {
  const focus = sameColour(hex, focusColour.value);
  const brk = sameColour(hex, breakColour.value);
  if (focus && brk) return "F/B";
  if (focus) return "F";
  if (brk) return "B";
  return "";
}

function pickColour(hex: string) {
  if (nextTarget.value === "focus") {
    focusColour.value = hex;
    nextTarget.value = "break";
    return;
  }
  breakColour.value = hex;
  nextTarget.value = "focus";
}

function whole(n: number): boolean {
  return Number.isInteger(n);
}

function submit() {
  localError.value = null;
  const draft: PomodoroDraft = {
    workMin: workMin.value,
    breakMin: breakMin.value,
    cycles: cycles.value,
    lastBreak: lastBreak.value,
    focusTopic: focusTopic.value.trim(),
    breakTopic: breakTopic.value.trim(),
    focusColour: focusColour.value,
    breakColour: breakColour.value,
  };
  if (!draft.focusTopic || !draft.breakTopic) {
    localError.value = "Topics cannot be empty.";
    return;
  }
  if (!whole(draft.workMin) || draft.workMin < 1) {
    localError.value = "Work must be a whole number of minutes, at least 1.";
    return;
  }
  if (!whole(draft.breakMin) || draft.breakMin < 0) {
    localError.value = "Break must be a whole number of minutes, or 0.";
    return;
  }
  if (!whole(draft.cycles) || draft.cycles < 1) {
    localError.value = "Cycles must be a whole number, at least 1.";
    return;
  }
  const rows = buildPomodoroRows(draft, props.appendAt);
  if (!pomodoroFits(rows)) {
    localError.value = "This run passes 168 hours. Nothing was added.";
    return;
  }
  emit("create", draft);
}

</script>

<template>
  <PopoverShell
    tag="form"
    guard="[data-pomodoro-builder]"
    class="pop"
    data-pomodoro-builder
    @close="emit('close')"
    @submit.prevent="submit"
  >
    <div class="metrics">
      <label class="metric">
        Cycles
        <input v-model.number="cycles" type="number" min="1" step="1" />
      </label>
      <label class="metric">
        Work
        <input v-model.number="workMin" type="number" min="1" step="1" />
      </label>
      <label class="metric">
        Break
        <input v-model.number="breakMin" type="number" min="0" step="1" />
      </label>
    </div>
    <div class="switch-row">
      <button
        type="button"
        class="switch"
        role="switch"
        :aria-checked="lastBreak"
        @click="lastBreak = !lastBreak"
      >
        <span class="switch-knob" />
      </button>
      <span>Last break</span>
    </div>
    <div class="topics">
      <label class="field">
        Focus topic
        <input v-model="focusTopic" type="text" />
      </label>
      <label class="field">
        Break topic
        <input v-model="breakTopic" type="text" />
      </label>
      <div class="swatches" role="listbox" aria-label="Focus and break colour">
        <button
          v-for="hex in COLOUR_CYCLE"
          :key="hex"
          type="button"
          class="swatch"
          :class="{ marked: markFor(hex) !== '' }"
          :style="{ background: hex }"
          :aria-label="markFor(hex) ? `${markFor(hex)} ${hex}` : hex"
          @click="pickColour(hex)"
        >
          {{ markFor(hex) }}
        </button>
      </div>
    </div>
    <p v-if="localError || fail" class="err">{{ localError || fail }}</p>
    <div class="actions">
      <button type="button" class="btn" @click="emit('close')">Cancel</button>
      <button type="submit" class="btn primary">Create</button>
    </div>
  </PopoverShell>
</template>

<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped>
.pop {
  width: min(28rem, 80vw);
  max-height: min(32rem, 70vh);
  display: flex;
  flex-direction: column;
  gap: var(--u-2);
  padding: var(--pad);
}
.metrics {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
}
.metric {
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
  font-size: var(--size-body);
  font-weight: 700;
}
.metric input {
  width: 100%;
  box-sizing: border-box;
  border-radius: var(--radius-control);
  padding: var(--u-1);
  background: var(--color-bg);
  color: var(--color-text);
  font: inherit;
  font-size: var(--size-title);
  font-weight: 700;
  text-align: center;
  line-height: var(--lh-title);
  font-variant-numeric: tabular-nums;
  corner-shape: var(--corner-shape);
}
.switch-row {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  font-size: var(--size-body);
  font-weight: 700;
}
/* A drawn switch: 40 × 24 track, 16px knob inset 4px (its inset is drawing, not spacing). */
.switch {
  width: calc(var(--unit) * 5);
  height: var(--control-h);
  padding: 4px;
  border-radius: 999px;
  background: var(--color-bg);
  cursor: pointer;
}
.switch[aria-checked="true"] {
  background: var(--color-accent);
  border-color: var(--color-accent);
}
.switch-knob {
  display: block;
  width: var(--u-2);
  height: var(--u-2);
  border-radius: 999px;
  background: var(--color-surface);
  transition: transform 120ms ease;
}
.switch[aria-checked="true"] .switch-knob {
  transform: translateX(16px);
}
.topics {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--u-1) var(--u-2);
}
.field {
  display: flex;
  flex-direction: column;
  gap: var(--u-1);
  font-size: var(--size-body);
  font-weight: 700;
}
.field input {
  border-radius: var(--radius-control);
  height: var(--control-h);
  padding: 0 var(--u-1);
  background: var(--color-bg);
  color: var(--color-text);
  font: inherit;
  font-weight: 400;
  corner-shape: var(--corner-shape);
}
.swatches {
  grid-column: 2;
  grid-row: 1 / span 2;
  display: flex;
  flex-wrap: wrap;
  align-content: start;
  gap: var(--u-1);
}
.swatch {
  width: var(--control-h);
  height: var(--control-h);
  border-radius: 999px;
  border: 2px solid transparent;
  padding: 0;
  color: var(--white);
  font-size: var(--size-label);
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
}
.swatch.marked {
  border-color: var(--color-accent);
}
.err {
  margin: 0;
  padding-left: 8px;
  border-left: 2px solid var(--color-danger);
  color: var(--color-text);
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
