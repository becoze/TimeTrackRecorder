<script setup lang="ts">
import { onMounted, onUnmounted, ref } from "vue";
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
const focusColour = ref("#4670F6");
const breakColour = ref("#A0CE62");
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

function onDocPointer(e: PointerEvent) {
  const t = e.target;
  if (t instanceof Element && t.closest("[data-pomodoro-builder]")) return;
  emit("close");
}

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  emit("close");
}

onMounted(() => {
  document.addEventListener("pointerdown", onDocPointer, true);
  window.addEventListener("keydown", onKey, true);
});

onUnmounted(() => {
  document.removeEventListener("pointerdown", onDocPointer, true);
  window.removeEventListener("keydown", onKey, true);
});
</script>

<template>
  <form class="pop" data-pomodoro-builder @submit.prevent="submit">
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
  </form>
</template>

<style scoped>
.pop {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  z-index: 8;
  width: min(28rem, 80vw);
  max-height: min(32rem, 70vh);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  box-shadow: 0 6px 18px color-mix(in srgb, var(--color-text) 12%, transparent);
}
.metrics {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
}
.metric {
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
}
.metric input {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 10px 8px;
  background: var(--color-bg);
  color: var(--color-text);
  font: inherit;
  font-size: 20px;
  font-weight: 700;
  text-align: center;
}
.switch-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 600;
}
.switch {
  width: 36px;
  height: 20px;
  padding: 2px;
  border: 1px solid var(--color-border);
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
  width: 14px;
  height: 14px;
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
  gap: 8px 12px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
}
.field input {
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 6px 8px;
  background: var(--color-bg);
  color: var(--color-text);
  font: inherit;
  font-weight: 500;
}
.swatches {
  grid-column: 2;
  grid-row: 1 / span 2;
  display: flex;
  flex-wrap: wrap;
  align-content: start;
  gap: 6px;
}
.swatch {
  width: calc(18px * 1.3);
  height: calc(18px * 1.3);
  border-radius: 999px;
  border: 2px solid transparent;
  padding: 0;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
}
.swatch.marked {
  border-color: #000;
}
.err {
  margin: 0;
  font-size: 12px;
  color: #c53030;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
.btn {
  border: 1px solid var(--color-border);
  background: var(--color-bg);
  color: var(--color-text);
  border-radius: 6px;
  padding: 6px 10px;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.btn.primary {
  border-color: var(--color-accent);
  background: var(--color-accent);
  color: #fff;
}
</style>
