<script setup lang="ts">
import { useOnColour } from "../../composables/useOnColour";
import { colourName } from "../../lib/timeline/colourCycle";
import Icon from "../ui/Icon.vue";

const props = defineProps<{ colour: string; selected: boolean }>();
const on = useOnColour(() => props.colour);
</script>

<template>
  <button type="button" class="choice" :aria-pressed="selected"
    :title="colourName(colour) ?? colour" :aria-label="colourName(colour) ?? colour">
    <span class="disc on-colour" :style="{ backgroundColor: colour }" :data-on="on">
      <Icon name="success" />
    </span>
  </button>
</template>

<style scoped>
.choice, .disc { display: grid; place-items: center; }
.choice {
  height: var(--u-4);
  border: 0;
  padding: 0;
  background: transparent;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  cursor: pointer;
}
.choice:hover { background: var(--color-bg); }
.disc {
  width: var(--u-3);
  height: var(--u-3);
  border-radius: 50%;
  transition: transform var(--picker-pop-ms) var(--picker-pop-ease);
}
.disc svg { transition: opacity 120ms ease; }
[aria-pressed="false"] .disc { transform: scale(calc(2 / 3)); }
[aria-pressed="false"]:hover .disc { transform: scale(calc(5 / 6)); }
[aria-pressed="false"] .disc svg { opacity: 0; }
[data-still] .disc, [data-still] .disc svg { transition: none; }
</style>
