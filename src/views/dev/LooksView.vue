<script setup lang="ts">
// Dev only (V3.4 T59 S1.6): the property editor's new looks on their own, so they can be judged
// before the editor is built around them: the station time and date pickers, the on-colour chip and
// trash on four activity colours, and a running Doing's arrowhead with the minute clock. The router
// loads this page only under import.meta.env.DEV; the capture's `dev-looks*` scenes drive it.
import { computed, ref } from "vue";
import TimePicker from "../../components/ui/TimePicker.vue";
import DatePicker from "../../components/ui/DatePicker.vue";
import ListPicker, { type ListOption } from "../../components/ui/ListPicker.vue";
import DeleteButton from "../../components/ui/DeleteButton.vue";
import AoMark from "../../components/ui/AoMark.vue";
import { useOnColour } from "../../composables/useOnColour";
import { useMinuteClock } from "../../composables/useMinuteClock";
import { dayLabel } from "../../lib/time/datePicker";
import { COLOUR_CYCLE } from "../../lib/timeline/colourCycle";

const start = ref("08:00");
const end = ref("10:30");
const startDate = ref("2026-09-15");
const endDate = ref("2026-09-15");
const endText = computed(() => (endDate.value === startDate.value ? "Same day" : dayLabel(endDate.value)));

/** Royal blue, Soft red, Yellow, Violet: two that take Ink, a light one, and one that takes Paper. */
const bands = [13, 15, 6, 12].map((i) => {
  const hex = COLOUR_CYCLE[i];
  return { hex, on: useOnColour(() => hex) };
});
const options: ListOption[] = [
  { key: "blank", label: "Blank", icon: "reset", hint: "new activity", rule: true },
  { key: "code", label: "Code review", swatch: COLOUR_CYCLE[0] },
  { key: "walk", label: "Walk", swatch: COLOUR_CYCLE[7] },
];

const now = useMinuteClock();
const pad = (n: number) => String(n).padStart(2, "0");
const nowText = computed(() => `${pad(now.value.getHours())}:${pad(now.value.getMinutes())}`);
</script>

<template>
  <section class="looks">
    <header>
      <h1>Looks</h1>
      <p>Dev only · V3.4 T59 stage 1: the property editor's new looks, before the editor uses them.</p>
    </header>

    <div class="block">
      <h2>Station time</h2>
      <div class="row">
        <div class="stn">
          <span class="label">Start</span>
          <TimePicker v-model="start" look="station" label="Start time" :step="5" />
        </div>
        <div class="stn">
          <span class="label">End</span>
          <TimePicker v-model="end" look="station" label="End time" :step="5" />
        </div>
        <div class="stn">
          <span class="label">Set by the group</span>
          <TimePicker model-value="18:00" look="station" label="Locked time" disabled />
        </div>
      </div>
    </div>

    <div class="block">
      <h2>Station date</h2>
      <div class="row">
        <div class="stn sl">
          <span class="label">Start</span>
          <DatePicker v-model="startDate" look="station" :text="dayLabel(startDate)" label="Start date" />
        </div>
        <div class="stn sl">
          <span class="label">End</span>
          <DatePicker v-model="endDate" look="station" :text="endText" label="End date" />
        </div>
        <div class="stn sl">
          <span class="label">Locked</span>
          <DatePicker model-value="2026-09-15" look="station" text="Tue 15 Sep" label="Locked date" disabled />
        </div>
      </div>
    </div>

    <div class="block">
      <h2>On colour</h2>
      <div class="bands">
        <div v-for="b in bands" :key="b.hex" class="band on-colour" :data-on="b.on.value" :style="{ background: b.hex }">
          <div class="band-row">
            <ListPicker look="on-colour" label="Template" prompt="Apply a template" :options="options" />
            <span class="spacer" />
            <button type="button" class="chip">Show on timeline</button>
            <DeleteButton look="on-colour" label="Delete activity" />
          </div>
          <p class="topic">Deep work</p>
        </div>
      </div>
    </div>

    <div class="block">
      <h2>Doing end</h2>
      <div class="row">
        <div class="stn doing">
          <AoMark kind="doing" :colour="COLOUR_CYCLE[13]" />
          <AoMark kind="doing" head dir="down" :size="24" :colour="COLOUR_CYCLE[13]" />
          <span class="label">Now</span>
          <span class="now">{{ nowText }}</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped src="../../styles/shared/editor.css"></style>

<style scoped>
.looks {
  min-width: 0;
  overflow-x: hidden;
  padding: var(--pad);
  display: grid;
  gap: var(--gap);
  align-content: start;
  overflow-y: auto;
  height: 100%;
}
h1 {
  margin: 0;
  font-size: var(--size-page);
  line-height: var(--lh-page);
}
header p {
  margin: 0;
  color: var(--color-text-muted);
}
.block {
  background: var(--color-surface);
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  padding: var(--pad);
  display: grid;
  gap: var(--u-2);
}
h2 {
  margin: 0;
  font-size: var(--size-section);
  line-height: var(--lh-section);
}
.row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--u-4);
  align-items: flex-start;
}
.stn {
  display: grid;
  gap: var(--u-1);
  justify-items: start;
}
.sl {
  grid-auto-flow: column;
  align-items: center;
}
.bands {
  display: grid;
  gap: var(--gap);
}
.band {
  border-radius: var(--radius-block);
  corner-shape: var(--corner-shape);
  padding: var(--u-2);
  display: grid;
  gap: var(--u-1);
}
.band-row {
  display: flex;
  align-items: center;
  gap: var(--u-1);
}
.spacer {
  flex: 1;
}
.chip {
  height: var(--control-h);
  border: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  padding: 0 var(--u-1);
  background: var(--on-fill);
  color: var(--on);
  font-weight: 700;
}
.chip:hover {
  background: var(--on-fill-hover);
}
.topic {
  margin: 0;
  font-size: var(--size-page);
  line-height: var(--lh-page);
  font-weight: 700;
}
.doing {
  grid-auto-flow: column;
  align-items: center;
}
.now {
  font-size: var(--size-page);
  line-height: var(--lh-page);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
</style>
