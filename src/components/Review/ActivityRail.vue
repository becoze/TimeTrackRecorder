<script setup lang="ts">
import { computed, ref, shallowRef, watchPostEffect } from "vue";
import { railSpacing, type ActivityRail, type RailBox } from "../../lib/review/activityRail";
import { paintActivityRail } from "../../lib/review/paintActivityRail";
import { readCanvasColours } from "../../lib/timeline/canvasKit/colours";

const props = defineProps<{
  rail: ActivityRail;
  hovered: number | null;
  muted: (id: number) => boolean;
}>();

const sheet = ref<HTMLElement>();
const canvas = ref<HTMLCanvasElement>();
const size = shallowRef<{ width: number; height: number; boxes: RailBox[] }>();
const spacing = computed(() => railSpacing(size.value?.width ?? 256, props.rail.lanes));

// Measure the actual names, including wrapping and the time reveal. The rail
// belongs to the scrolling sheet, so scrolling needs no measuring or repaint.
watchPostEffect(onCleanup => {
  const el = sheet.value;
  if (!el) return;
  // TransitionGroup keeps a hidden row until its leave finishes. Counting it
  // skips this redraw, and removing it later won't trigger another measurement.
  // Observe the stable list item. Its first child switches between a button and a name field.
  const rows = [...el.querySelectorAll<HTMLElement>("li:not(.toast-leave-active)")];
  if (rows.length !== props.rail.routes.length) return;
  function measure() {
    const boxes = rows.map(row => ({ top: row.offsetTop, height: row.firstElementChild!.clientHeight }));
    size.value = { width: el!.clientWidth, height: el!.offsetHeight, boxes };
  }
  const observer = new ResizeObserver(measure);
  observer.observe(el);
  for (const row of rows) observer.observe(row);
  onCleanup(() => observer.disconnect());
  measure();
});

watchPostEffect(() => {
  const target = canvas.value;
  const ctx = target?.getContext("2d");
  const colours = readCanvasColours();
  if (!target || !ctx || !colours || !size.value) return;
  const { boxes, height } = size.value;
  if (!height || boxes.length !== props.rail.routes.length) return;
  const { width } = spacing.value;
  const scale = Math.min(window.devicePixelRatio, 16384 / height);
  target.width = Math.ceil(width * scale);
  target.height = Math.ceil(height * scale);
  ctx.scale(target.width / width, target.height / height);
  paintActivityRail(ctx, props.rail, {
    spacing: spacing.value, boxes, bottom: height - 8, colours, hovered: props.hovered, muted: props.muted,
  });
});
</script>

<template>
  <div ref="sheet" class="sheet" :class="{ crowded: rail.lanes >= 5 }"
    :style="{ '--rail': spacing.width + 'px', '--tail': rail.tail + 'px' }">
    <slot />
    <canvas ref="canvas" aria-hidden="true" />
  </div>
</template>

<style scoped>
.sheet {
  position: relative;
  padding-block: var(--unit) calc(var(--unit) + var(--tail));
}
canvas {
  position: absolute;
  inset: 0 auto auto 0;
  width: var(--rail);
  height: 100%;
  pointer-events: none;
}
</style>
