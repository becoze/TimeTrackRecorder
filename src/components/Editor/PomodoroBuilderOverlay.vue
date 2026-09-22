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
const localError = ref<string | null>(null);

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

function onKey(e: KeyboardEvent) {
  if (e.key !== "Escape") return;
  e.preventDefault();
  emit("close");
}

onMounted(() => {
  window.addEventListener("keydown", onKey, true);
});

onUnmounted(() => {
  window.removeEventListener("keydown", onKey, true);
});
</script>

<template>
  <div class="backdrop" data-pomodoro-builder @pointerdown.self="emit('close')">
    <form class="card" data-pomodoro-builder @submit.prevent="submit">
      <h3>Pomodoro Builder</h3>
      <label class="field">
        Work (minutes)
        <input v-model.number="workMin" type="number" min="1" step="1" />
      </label>
      <label class="field">
        Break (minutes)
        <input v-model.number="breakMin" type="number" min="0" step="1" />
      </label>
      <label class="field">
        Cycles
        <input v-model.number="cycles" type="number" min="1" step="1" />
      </label>
      <label class="check">
        <input v-model="lastBreak" type="checkbox" />
        Last break
      </label>
      <label class="field">
        Focus topic
        <input v-model="focusTopic" type="text" />
      </label>
      <div class="swatches" role="listbox" aria-label="Focus colour">
        <button
          v-for="hex in COLOUR_CYCLE"
          :key="`f-${hex}`"
          type="button"
          class="swatch"
          :class="{ on: focusColour === hex }"
          :style="{ background: hex }"
          :aria-label="hex"
          @click="focusColour = hex"
        />
      </div>
      <label class="field">
        Break topic
        <input v-model="breakTopic" type="text" />
      </label>
      <div class="swatches" role="listbox" aria-label="Break colour">
        <button
          v-for="hex in COLOUR_CYCLE"
          :key="`b-${hex}`"
          type="button"
          class="swatch"
          :class="{ on: breakColour === hex }"
          :style="{ background: hex }"
          :aria-label="hex"
          @click="breakColour = hex"
        />
      </div>
      <p v-if="localError || fail" class="err">{{ localError || fail }}</p>
      <div class="actions">
        <button type="button" class="btn" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn primary">Create</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.backdrop {
  position: fixed;
  inset: 0;
  z-index: 40;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
  background: color-mix(in srgb, var(--color-text) 28%, transparent);
}
.card {
  width: min(22rem, 100%);
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: 8px;
  padding: 16px;
}
.card h3 {
  margin: 0 0 4px;
  font-size: 15px;
}
.field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  font-weight: 600;
}
.field input,
.check {
  font: inherit;
  font-weight: 500;
}
.field input[type="text"],
.field input[type="number"] {
  border: 1px solid var(--color-border);
  border-radius: 6px;
  padding: 6px 8px;
  background: var(--color-bg);
  color: var(--color-text);
}
.check {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.swatches {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.swatch {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 2px solid transparent;
  padding: 0;
  cursor: pointer;
}
.swatch.on {
  border-color: var(--color-text);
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
