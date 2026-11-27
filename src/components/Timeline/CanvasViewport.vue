<script setup lang="ts">
// The host both timeline canvases paint into (V3.3 T46): a scroll box with a tall inner box and
// a sticky canvas that stays in view. The canvas shell owns what happens inside — it reads the
// two exposed elements. Overlays above the canvas (Home's now cluster, the station menus) come in
// through the slot. The scroll box takes focus on a press (no ring), so the station keys reach the
// canvas's own keydown on the frame (V3.4 T65 Q46).
import { ref } from "vue";

defineProps<{
  /** Height of the scrollable content in CSS pixels (from the camera). */
  contentHeight: number;
}>();

const scrollEl = ref<HTMLElement | null>(null);
const canvasEl = ref<HTMLCanvasElement | null>(null);

defineExpose({ scrollEl, canvasEl });
</script>

<template>
  <div class="canvas-frame">
    <div ref="scrollEl" class="canvas-scroll" tabindex="-1">
      <div class="canvas-inner" :style="{ height: `${contentHeight}px` }">
        <canvas ref="canvasEl" class="canvas-el" />
      </div>
    </div>
    <slot />
  </div>
</template>

<style scoped>
.canvas-frame {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.canvas-scroll {
  width: 100%;
  height: 100%;
  overflow: auto;
  overscroll-behavior: contain;
  background: var(--color-bg);
  cursor: crosshair;
  touch-action: pan-y;
  scrollbar-width: none;
  outline: none;
}

.canvas-scroll::-webkit-scrollbar {
  width: 0;
  height: 0;
}

.canvas-scroll.is-drawing {
  user-select: none;
  cursor: crosshair;
}

.canvas-inner {
  position: relative;
  width: 100%;
}

.canvas-el {
  position: sticky;
  top: 0;
  left: 0;
  display: block;
  pointer-events: none;
}
</style>
