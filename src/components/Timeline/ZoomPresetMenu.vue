<script setup lang="ts">
// The toolbar's zoom presets (V3.4 T77 Q10, Q11): the % button opens them, right-aligned under it (centred, the
// pop met the window's edge), in the Sort and Curve menus' look. A row zooms there (on the camera spring) and
// closes; the current zoom is bold, the canvas's default says so.
import PopoverShell from "../ui/PopoverShell.vue";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { toastMotionCssVars } from "../../lib/motion/toastMotion";
import type { ZoomPreset } from "../../lib/timeline/timeMath";

defineProps<{ open: boolean; zoom: number; presets: ZoomPreset[]; guard: string }>();
const emit = defineEmits<{ pick: [zoom: number]; close: [] }>();

const { effectiveReduce } = useReduceMotion();
const motionVars = toastMotionCssVars();
</script>

<template>
  <Transition name="pop-motion" :css="!effectiveReduce">
    <PopoverShell
      v-if="open"
      :guard="guard"
      fit
      class="pop"
      role="menu"
      aria-label="Zoom presets"
      :style="motionVars"
      @close="emit('close')"
    >
      <p class="head-row"><span class="topic">Zoom</span></p>
      <ul class="list">
        <li
          v-for="p in presets"
          :key="p.zoom"
          class="row"
          :class="{ 'row--current': p.zoom === zoom }"
          role="menuitem"
          tabindex="0"
          @click="emit('pick', p.zoom)"
          @keydown.enter.prevent="emit('pick', p.zoom)"
        >
          <span class="name">{{ p.zoom }}%</span>
          <span class="hint">{{ p.hours }} h<template v-if="p.isDefault"> · default</template></span>
        </li>
      </ul>
    </PopoverShell>
  </Transition>
</template>

<style scoped src="../../styles/shared/rows.css"></style>
<style scoped src="../../styles/shared/pop-motion.css"></style>
<style scoped src="../../styles/shared/toolbar-menu.css"></style>
<style scoped>
.name {
  font-variant-numeric: tabular-nums;
}

/* Right-aligned, so it grows from its button's corner. */
.pop-motion-enter-active {
  transform-origin: top right;
}
</style>
