<script setup lang="ts">
import { computed, reactive, ref, watch } from "vue";
import DurationPicker from "../ui/DurationPicker.vue";
import Switch from "../ui/Switch.vue";
import Icon from "../ui/Icon.vue";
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
    <div class="form-body panel-scroll" tabindex="0">
    <div class="pair">
      <div>Start from 0h<DurationPicker label="Start" :minutes="start" allow-zero @change="start = $event" /></div>
      <label>Cycles<input v-model.number="setup.cycles" type="number" min="1" /></label>
    </div>
    <template v-for="key in intervals" :key="key">
      <div v-if="key === 'long'" class="check">Long breaks<Switch v-model="setup.longEnabled" label="Long breaks" /></div>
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
          <div>Duration
            <DurationPicker :label="labels[key] + ' duration'" :minutes="setup[key].minutes" :allow-zero="key === 'pause'"
              @change="setup[key].minutes = $event; setup[key].manual = true" />
          </div>
        </div>
        <div v-if="palette === key" class="palette">
          <button v-for="hex in COLOUR_CYCLE" :key="hex" type="button" class="colour"
            :aria-label="colourName(hex) ?? hex" :style="{ background: hex }"
            :aria-pressed="hex === setup[key].colour" @click="pickColour(key, hex)" />
        </div>
      </fieldset>
    </template>
    <div class="check">Include a final break<Switch v-model="setup.lastBreak" label="Include a final break" /></div>
    </div>
    <div class="result">
    <p v-if="result.error || fail" class="error-line" role="alert">{{ result.error || fail }}</p>
    <p v-else>{{ result.rows.length }} activities · {{ formatDuration(latestMinutes(result.rows) - start) }}</p>
    <footer>
      <button type="button" class="btn" :disabled="busy" @click="emit('close')">Cancel</button>
      <button type="submit" class="btn emphasis" :disabled="busy || !!result.error"><Icon name="plus" />Create</button>
    </footer>
    </div>
  </form>
</template>

<style scoped src="../../styles/shared/actions.css"></style>
<style scoped>
.form-body { min-height: 0; flex: 1; overflow: auto; padding-inline: var(--pad); }
.result { padding-inline: var(--pad); }
.result p { margin: var(--gap) 0 0; }
.builder { display: flex; flex-direction: column; background: var(--color-surface); padding: var(--pad) 0 0; font-size: var(--size-body); }
h2 { font-size: var(--size-section); margin: 0 var(--pad) var(--pad); }
fieldset { margin: var(--u-2) 0; border: 0; border-top: 1px solid var(--color-border); padding: var(--u-1) 0 0; min-width: 0; }
legend { font-weight: 700; padding-right: var(--u-1); }
.pair { display: grid; gap: var(--pad); }
.pair > * { display: grid; gap: var(--gap); min-width: 0; }
label { display: block; }
.check { justify-content: space-between; }
select { border: 0; font: inherit; }
input, select { display: block; border-radius: var(--radius-control); corner-shape: var(--corner-shape); padding: 0 var(--u-1); background: var(--color-bg); width: 100%; min-width: 0; height: var(--u-4); color: inherit; }
select, .check { margin-bottom: var(--u-1); }
.topic, .check, footer { display: flex; align-items: center; gap: var(--u-1); }
.palette { display: flex; flex-wrap: wrap; gap: var(--gap); padding: var(--u-1) 0; }
.colour { flex: 0 0 var(--control-h); height: var(--control-h); border-radius: 50%; }
.colour[aria-pressed=true] { outline: 2px solid var(--color-text); outline-offset: 1px; }
.interval > * { min-width: 0; }
footer { justify-content: space-between; background: var(--color-surface); padding: var(--u-1) 0; }
</style>
