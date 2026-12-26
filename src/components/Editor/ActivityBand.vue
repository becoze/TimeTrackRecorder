<script setup lang="ts">
// The property editor's band (V3.4 T59, design D · Metro): the activity's colour across the top,
// with the template chip, Show on timeline, the trash (the `delete` slot) and Close; the eyebrow
// (kind · colour name), the topic at 32/40, and Colour growing the 20 swatches in a 5 × 4 grid.
// While the note is open it folds to a strip: the eyebrow and Colour go, the topic drops to 16/24
// (Q9). Text and controls follow the on-colour rule (Q8); no colour: a Base band in Ink.
import { computed, ref, watch } from "vue";
import Icon from "../ui/Icon.vue";
import ListPicker, { type ListOption } from "../ui/ListPicker.vue";
import { useOnColour } from "../../composables/useOnColour";
import { deleteMotionCssVars } from "../../lib/motion/deleteMotion";
import { prefersReducedMotion } from "../../lib/timeline/spring";
import { colourName, COLOUR_CYCLE } from "../../lib/timeline/colourCycle";

const props = defineProps<{
  colour: string | null;
  topic: string;
  /** "Line", "Doing" or "Dot". */
  kind: string;
  /** A plan member: the topic, colour and template are the group's (Q7). */
  locked: boolean;
  folded: boolean;
  templateOptions?: ListOption[];
  /** How far the trash's open group runs left of it, px; 0 while closed (Q15, CHK-3). */
  trashReach?: number;
}>();

const emit = defineEmits<{
  commit: [value: string];
  "update:topic": [value: string];
  pickTemplate: [key: string];
  pickColour: [hex: string];
  show: [];
  close: [];
}>();

const on = useOnColour(() => props.colour);
const colourOpen = ref(false);
const eyebrow = computed(() => {
  const name = colourName(props.colour);
  return name ? `${props.kind} · ${name}` : props.kind;
});
const isActive = (hex: string) => props.colour?.toLowerCase() === hex.toLowerCase();

/**
 * Show on timeline gives way while the trash's group is open (Q15, as the group page's name does
 * in T57 Q16): it slides left by the group's width into the free space, or, with too little room,
 * fades out; on the delete's own motion.
 */
const spacerEl = ref<HTMLElement | null>(null);
const giveWay = ref<"none" | "slide" | "fade">("none");
const giveWayMotion = ref<Record<string, string>>({});
watch(
  () => props.trashReach ?? 0,
  (reach) => {
    giveWayMotion.value = { ...deleteMotionCssVars(prefersReducedMotion()), "--give-way": `${-reach}px` };
    if (!reach) {
      giveWay.value = "none";
      return;
    }
    giveWay.value = (spacerEl.value?.offsetWidth ?? 0) >= reach ? "slide" : "fade";
  },
);
</script>

<template>
  <header
    class="band on-colour"
    :class="{ folded, neutral: !colour }"
    :data-on="on"
    :style="{ '--band': colour ?? 'var(--color-bg)' }"
  >
    <div class="band-row">
      <slot name="actions" />
      <ListPicker v-if="templateOptions"
        look="on-colour"
        label="Template"
        prompt="Apply a template"
        :options="templateOptions"
        :disabled="locked"
        @pick="emit('pickTemplate', $event)"
      />
      <span ref="spacerEl" class="spacer" />
      <button
        type="button"
        v-if="templateOptions"
        class="on-btn show"
        :class="`show--${giveWay}`"
        :style="giveWayMotion"
        title="Scroll timeline to this activity’s start"
        aria-label="Show on timeline"
        @click="emit('show')"
      >
        <span>Show on timeline</span>
        <Icon name="now" set="canvas" />
      </button>
      <slot name="delete" />
      <button type="button" class="on-btn icon" title="Close (Esc)" aria-label="Close editor" @click="emit('close')">
        <Icon name="close" />
      </button>
    </div>
    <div class="fold"><div><span class="eyebrow">{{ eyebrow }}</span></div></div>
    <input
      class="topic"
      :value="topic"
      type="text"
      aria-label="Topic"
      autocomplete="off"
      spellcheck="true"
      :disabled="locked"
      @change="emit('commit', ($event.target as HTMLInputElement).value)"
      @input="emit('update:topic', ($event.target as HTMLInputElement).value)"
    />
    <div class="fold">
      <div class="colours">
        <button
          type="button"
          class="on-btn"
          :aria-expanded="colourOpen"
          :disabled="locked"
          @click="colourOpen = !colourOpen"
        >
          Colour <Icon name="chevron" class="chev" :class="{ up: colourOpen }" />
        </button>
        <div class="grow" :class="{ on: colourOpen && !locked }">
          <div>
            <div class="swatches" role="listbox" aria-label="Colour">
              <button
                v-for="hex in COLOUR_CYCLE"
                :key="hex"
                type="button"
                class="swatch"
                role="option"
                :class="{ active: isActive(hex) }"
                :style="{ background: hex }"
                :title="colourName(hex) ?? hex"
                :aria-label="colourName(hex) ?? hex"
                :aria-selected="isActive(hex)"
                @click="emit('pickColour', hex)"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
/* The band (Q8): the activity's colour, recolouring with the line; 16px padding, 8px between rows.
   Its motion comes from the editor (lib/motion/editorMotion.ts, CHK-2). */
.band {
  display: grid;
  gap: var(--u-1);
  padding: var(--u-2);
  background: var(--band);
  transition: background-color var(--ed-recolour-ms) ease;
}
.band-row {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  min-width: 0;
}
.spacer {
  flex: 1;
}
.on-btn {
  display: inline-flex;
  align-items: center;
  gap: calc(var(--u-1) / 2);
  height: var(--control-h);
  padding: 0 var(--u-1);
  border: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: var(--on-fill);
  color: var(--on);
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}
.on-btn:hover:not(:disabled) {
  background: var(--on-fill-hover);
}
.on-btn:disabled {
  opacity: 0.6;
  cursor: default;
}
/* Giving way to the trash's group (Q15): by transform, so the row never moves. */
.show {
  transition:
    transform var(--del-out-ms, 0ms) var(--del-ease, ease),
    opacity var(--del-out-ms, 0ms) var(--del-ease, ease);
}
.show--slide,
.show--fade {
  transition:
    transform var(--del-open-ms) var(--del-ease),
    opacity var(--del-open-ms) var(--del-ease);
}
.show--slide {
  transform: translateX(var(--give-way));
}
.show--fade {
  opacity: 0;
  pointer-events: none;
}
.on-btn.icon {
  width: var(--control-h);
  padding: 0;
  justify-content: center;
}
.show .icon { display: none; }
@container editor (max-width: 391px) {
  .band-row { gap: calc(var(--gap) / 2); }
  .show { padding: 0; width: var(--control-h); justify-content: center; }
  .show span { display: none; }
  .show .icon { display: block; }
  .band-row .on-btn { flex-shrink: 0; }
}
.chev {
  transition: transform var(--ed-turn-ms) ease;
}
.chev.up {
  transform: rotate(180deg);
}
.eyebrow {
  font-size: var(--size-label);
  line-height: var(--lh-label);
  font-weight: 700;
  letter-spacing: var(--tracking-label);
  text-transform: uppercase;
  color: color-mix(in srgb, var(--on) 72%, transparent);
}
.topic {
  width: 100%;
  min-width: 0;
  border: 0;
  padding: 0;
  background: none;
  color: var(--on);
  font-size: var(--size-page);
  line-height: var(--lh-page);
  font-weight: 700;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  transition:
    font-size var(--ed-fold-ms) var(--ed-ease),
    line-height var(--ed-fold-ms) var(--ed-ease);
}
.topic:disabled {
  opacity: 0.72;
}
/* The note's fold (Q9): the eyebrow and Colour rows close, the topic drops to 16/24. */
.fold {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows var(--ed-fold-ms) var(--ed-ease);
}
.fold > * {
  min-height: 0;
  overflow: hidden;
}
.folded .fold {
  grid-template-rows: 0fr;
}
.folded .topic {
  font-size: var(--size-section);
  line-height: var(--lh-section);
}
.colours {
  display: grid;
  gap: var(--u-1);
  justify-items: start;
}
.grow {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition:
    grid-template-rows var(--ed-grow-ms) var(--ed-ease),
    opacity var(--ed-fade-ms) ease;
}
.grow > * {
  min-height: 0;
  overflow: hidden;
}
.grow.on {
  grid-template-rows: 1fr;
  opacity: 1;
}
/* The 20 swatches, 5 × 4 at 32px: each with a hairline in the band's text colour; the chosen one
   ringed in it, the band's colour between. */
.swatches {
  display: grid;
  grid-template-columns: repeat(5, var(--u-4));
  gap: var(--u-1);
  padding: var(--u-1) var(--u-1) var(--u-1) 0;
}
.swatch {
  width: var(--u-4);
  height: var(--u-4);
  border: 0;
  padding: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  box-shadow: 0 0 0 1px color-mix(in srgb, var(--on) 40%, transparent);
  cursor: pointer;
}
.swatch.active {
  box-shadow:
    0 0 0 2px var(--band),
    0 0 0 4px var(--on);
}
</style>
