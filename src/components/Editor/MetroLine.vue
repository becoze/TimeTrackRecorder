<script setup lang="ts">
// The property editor's metro line (V3.4 T59, design D · Metro): the activity's colour as a line
// from the band down through its stations (Start; the duration; End as a ring, or the Doing
// arrowhead, or nothing for a Dot), then a thin Grey line, unbroken, through the small stops
// (group, tags, kind, note) to the last (developer, stage 1 look). Layout only: the editor fills
// each station and stop through slots, and keeps every value and handler.
import { computed, useSlots } from "vue";
import AoMark from "../ui/AoMark.vue";

const props = defineProps<{
  /** The activity's colour; none draws the line Grey. */
  colour: string | null;
  /** How the coloured line ends: a ring (a Line), the Doing arrowhead, or at Start (a Dot). */
  end: "ring" | "head" | "none";
}>();

const slots = useSlots();
const STOPS = ["group", "tags", "kind", "note"] as const;
const stops = computed(() => STOPS.filter((s) => slots[s]));
const line = computed(() => props.colour ?? "var(--color-text-muted)");
</script>

<template>
  <div class="metro" :style="{ '--line': line }">
    <div class="row stn" :class="{ 'to-grey': end === 'none' && stops.length > 0, 'ends-here': end === 'none' }">
      <div class="rc" aria-hidden="true"><span class="ring" /></div>
      <div class="sc"><slot name="start" /></div>
    </div>
    <template v-if="end !== 'none'">
      <div class="row mid">
        <div class="rc" aria-hidden="true" />
        <div class="mc"><slot name="duration" /></div>
      </div>
      <div class="row stn ends-here" :class="{ 'to-grey': stops.length > 0, 'head-end': end === 'head' }">
        <div class="rc" aria-hidden="true">
          <span v-if="end === 'ring'" class="ring" />
          <AoMark v-else class="head" kind="doing" head dir="down" :size="24" :colour="colour" />
        </div>
        <div class="sc"><slot name="end" /></div>
      </div>
    </template>
    <div v-for="(s, i) in stops" :key="s" class="row stop" :class="{ last: i === stops.length - 1 }">
      <div class="rc" aria-hidden="true"><span class="dot" /></div>
      <div class="pc"><slot :name="s" /></div>
    </div>
    <div v-if="$slots.hint" class="hint-row"><slot name="hint" /></div>
  </div>
</template>

<style scoped>
/* Geometry: a 24px rail column, 16px to the content. A station's ring sits on its time's middle
   (16 padding + the 24px label row + half the 40px time = 60px down); a stop's dot on its label's
   middle (24px down). The coloured line is 4px, the Grey line 2px, both centred in the rail. */
.metro {
  --ring-y: calc(var(--u-2) + var(--control-h) + var(--u-1) * 2.5);
  --dot-y: calc(var(--u-2) + var(--u-1));
  --rail-mid: calc(var(--u-3) / 2);
  display: grid;
  padding: 0 var(--pad) var(--u-2);
}
.row {
  display: grid;
  grid-template-columns: var(--u-3) minmax(0, 1fr);
  column-gap: var(--u-2);
}
.rc {
  position: relative;
}
/* The coloured line through the stations and the duration. */
.stn .rc::before,
.mid .rc::before {
  content: "";
  position: absolute;
  left: calc(var(--rail-mid) - var(--u-1) / 4);
  width: calc(var(--u-1) / 2);
  top: 0;
  bottom: 0;
  background: var(--line);
  transition: background-color var(--ed-recolour-ms) ease;
}
/* The last coloured station: the line stops at its ring, or at the arrowhead's notch. */
.stn.ends-here .rc::before {
  bottom: auto;
  height: var(--ring-y);
}
.stn.head-end .rc::before {
  height: calc(var(--ring-y) - var(--u-1));
}
/* Then the Grey line, from the ring's middle (or the arrowhead's tip) down through the stops. */
.to-grey .rc::after,
.stop .rc::before {
  content: "";
  position: absolute;
  left: calc(var(--rail-mid) - 1px);
  width: 2px;
  bottom: 0;
  background: var(--color-border);
}
.to-grey .rc::after {
  top: var(--ring-y);
}
.head-end.to-grey .rc::after {
  top: calc(var(--ring-y) + var(--u-1) * 1.5);
}
.stop .rc::before {
  top: 0;
}
.stop.last .rc::before {
  bottom: auto;
  height: var(--dot-y);
}
.ring {
  position: absolute;
  z-index: 1;
  left: calc(var(--rail-mid) - var(--u-1));
  top: calc(var(--ring-y) - var(--u-1));
  width: var(--u-2);
  height: var(--u-2);
  border: 4px solid var(--line);
  border-radius: 50%;
  background: var(--color-surface);
  transition: border-color var(--ed-recolour-ms) ease;
}
.head {
  position: absolute;
  z-index: 1;
  left: 0;
  top: calc(var(--ring-y) - var(--u-3) / 2);
}
.dot {
  position: absolute;
  z-index: 1;
  left: calc(var(--rail-mid) - var(--u-1) / 2);
  top: calc(var(--dot-y) - var(--u-1) / 2);
  width: var(--u-1);
  height: var(--u-1);
  border: 2px solid var(--color-text-muted);
  border-radius: 50%;
  background: var(--color-surface);
}
/* 16px above and below a station: with the duration's 8px, 24px each side of it (S5.3). */
.sc {
  padding: var(--u-2) 0;
  min-width: 0;
}
.mc {
  padding: var(--u-1) 0;
  color: var(--color-text-muted);
  min-width: 0;
}
.pc {
  padding: var(--u-2) 0 var(--u-1);
  display: grid;
  gap: var(--u-1);
  justify-items: start;
  min-width: 0;
}
.hint-row {
  padding: var(--u-2) 0 0 calc(var(--u-3) + var(--u-2));
}
</style>
