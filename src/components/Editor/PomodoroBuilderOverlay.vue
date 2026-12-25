<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import { useCategories } from "../../composables/useCategories";
import { useTemplates } from "../../composables/useTemplates";
import { pomodoroSetting } from "../../composables/pomodoroSetting";
import { chooseTemplate, generate, intervals, restoreSetup, type Interval } from "../../lib/timeline/pomodoro";
import { COLOUR_CYCLE, colourName } from "../../lib/timeline/colourCycle";
import { formatDuration } from "../../lib/review/daySummary";
import { latestMinutes } from "../../lib/timeline/group";
import type { PomodoroRow } from "../../lib/timeline/planMath";

const props = defineProps<{ appendAt: number; fail: string | null; busy: boolean }>();
const emit = defineEmits<{
  close: [];
  preview: [rows: PomodoroRow[], dirty: boolean];
  create: [rows: PomodoroRow[], settings: string];
}>();
const { templates } = useTemplates();
const { categories } = useCategories();
const setup = reactive(restoreSetup(pomodoroSetting.value.value, templates.value, categories.value));
const initial = JSON.stringify(setup);
const start = ref(props.appendAt);
const palette = ref<Interval>();
function pickColour(key: Interval, hex: string) {
  setup[key].colour = hex;
  setup[key].source = "";
  palette.value = undefined;
}
const labels = { focus: "Focus", pause: "Break", long: "Long Break" };
const result = computed(() => generate(setup, start.value, categories.value));
watch([setup, start], () => emit("preview", result.value.rows,
  initial !== JSON.stringify(setup) || start.value !== props.appendAt), { immediate: true });
function choose(key: Interval, event: Event) {
  const uuid = (event.target as HTMLSelectElement).value;
  chooseTemplate(setup[key], templates.value.find(t => t.uuid === uuid), categories.value);
}
</script>

<template>
  <form class="builder" aria-label="Create Pomodoro"
    @submit.prevent="!busy && !result.error && emit('create', result.rows, JSON.stringify(setup))"
    @keydown.esc.stop.prevent="emit('close')">
    <h2>Create Pomodoro</h2>
    <div class="pair">
      <label>Start (min)<input v-model.number="start" type="number" min="0" /></label>
      <label>Cycles<input v-model.number="setup.cycles" type="number" min="1" /></label>
    </div>
    <template v-for="key in intervals" :key="key">
      <label v-if="key === 'long'" class="check"><input v-model="setup.longEnabled" type="checkbox" />Long breaks</label>
      <fieldset v-if="key !== 'long' || setup.longEnabled">
        <legend>{{ labels[key] }}</legend>
        <select v-if="templates.length || (key === 'long' && setup.long.fallback)" :value="setup[key].source" :aria-label="labels[key] + ' Template'" @change="choose(key, $event)">
          <option value="">{{ key === 'long' && !setup.long.fallback ? 'Same as Break' : 'Manual' }}</option>
          <option v-if="key === 'long' && setup.long.fallback" value="inherit">Same as Break</option>
          <option v-for="t in templates" :key="t.uuid" :value="t.uuid">{{ t.topic }}</option>
        </select>
        <label v-if="key === 'long' && setup.long.fallback">Topic<input v-model="setup.long.topic" /></label>
        <div class="pair interval">
          <label v-if="key === 'long'">Every (cycles)<input v-model.number="setup.every" type="number" min="1" /></label>
          <div v-else>
            <span>Topic</span>
            <div class="topic">
              <button type="button" class="colour" :style="{ background: setup[key].colour }"
                :aria-label="labels[key] + ' colour'" :aria-expanded="palette === key"
                @click="palette = palette === key ? undefined : key" />
              <input v-model="setup[key].topic" :aria-label="labels[key] + ' topic'" @input="setup[key].source = ''" />
            </div>
          </div>
          <label>Minutes<input v-model.number="setup[key].minutes" type="number"
            :min="key === 'pause' ? 0 : 1" @input="setup[key].manual = true" /></label>
        </div>
        <div v-if="palette === key" class="palette">
          <button v-for="hex in COLOUR_CYCLE" :key="hex" type="button" class="colour"
            :aria-label="colourName(hex) ?? hex" :style="{ background: hex }"
            :aria-pressed="hex === setup[key].colour" @click="pickColour(key, hex)" />
        </div>
      </fieldset>
    </template>
    <label class="check"><input v-model="setup.lastBreak" type="checkbox" />Include a final break</label>
    <p v-if="result.error || fail" class="error-line" role="alert">{{ result.error || fail }}</p>
    <p v-else>{{ result.rows.length }} activities · {{ formatDuration(latestMinutes(result.rows) - start) }}</p>
    <footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">Cancel</button>
      <button type="submit" class="btn primary" :disabled="busy || !!result.error">Create</button>
    </footer>
  </form>
</template>

<style scoped src="../../styles/shared/buttons.css"></style>
<style scoped>
.builder { overflow: auto; background: var(--color-surface); padding: var(--pad); font-size: var(--size-body); }
h2 { font-size: var(--size-title); margin: 0 0 var(--u-2); }
fieldset { margin: var(--u-2) 0; border: 0; border-top: 1px solid var(--color-border); padding: var(--u-1) 0 0; min-width: 0; }
legend { font-weight: 700; padding-right: var(--u-1); }
.pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(calc(8 * var(--unit)), 32%); gap: var(--u-1); }
input:not([type=checkbox]), select { display: block; border-radius: var(--radius-control); corner-shape: var(--corner-shape); padding: 0 var(--u-1); background: var(--color-bg); width: 100%; min-width: 0; height: var(--control-h); color: inherit; }
select, .check { margin-bottom: var(--u-1); }
.topic, .check, footer { display: flex; align-items: center; gap: var(--u-1); }
.check input { accent-color: var(--color-text); }
.palette { display: flex; flex-wrap: wrap; gap: var(--gap); padding: var(--u-1) 0; }
.colour { flex: 0 0 var(--control-h); height: var(--control-h); border-radius: 50%; }
.colour[aria-pressed=true] { outline: 2px solid var(--color-text); outline-offset: 1px; }
.interval > * { min-width: 0; }
footer { position: sticky; bottom: 0; background: var(--color-surface); padding: var(--u-1) 0; }
</style>
