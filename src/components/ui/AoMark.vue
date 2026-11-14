<script setup lang="ts">
// An activity's mark off the canvas (V3.2 T26, blueprint §8 Set A), 24 × 16 in the activity's colour:
// Line ring–bar–ring, Dot one ring, Doing ring–bar–arrowhead (a solid notched arrowhead, our own
// drawing after rare-ui's railtoc plane; approved on the judge sheet 2026-11-02; corners 2.5px, T51 U2). Holes take the
// surface colour, so a zebra row that sets `--color-surface` gets matching holes. Kind from
// `aoKind` / `memberKind`. The arrowhead's shape comes from the canvas's one source
// (`arrowOutline`, V3.4 T59 Q13), so a change there reaches every mark. `head`: the arrowhead alone,
// `size` square, pointing `dir` (the property editor's running Doing: 24, down).
import { computed } from "vue";
import type { AoKind } from "../../lib/timeline/aoInterval";
import { arrowSvgPath, arrowVertsPointing } from "../../lib/timeline/doingPaint/geometry";

const props = withDefaults(
  defineProps<{
    kind: AoKind;
    colour: string | null;
    head?: boolean;
    dir?: "right" | "down";
    size?: number;
  }>(),
  { head: false, dir: "right", size: 16 },
);

/** The list mark's arrowhead: half 5 on (19, 8), pointing right. */
const LIST_HEAD = arrowSvgPath(arrowVertsPointing(19, 8, 5, "right"), 5);
const headPath = computed(() => {
  const h = props.size / 2;
  return arrowSvgPath(arrowVertsPointing(h, h, h, props.dir), h);
});
</script>

<template>
  <svg
    class="ao-mark"
    :viewBox="head ? `0 0 ${size} ${size}` : '0 0 24 16'"
    :width="head ? size : 24"
    :height="head ? size : 16"
    aria-hidden="true"
    focusable="false"
    :style="{ color: colour || 'var(--color-text-muted)' }"
  >
    <path v-if="head" :d="headPath" fill="currentColor" />
    <template v-else-if="kind === 'dot'">
      <circle cx="12" cy="8" r="4" fill="currentColor" />
      <circle cx="12" cy="8" r="2" class="hole" />
    </template>
    <template v-else>
      <rect x="7" y="6" width="10" height="4" fill="currentColor" />
      <circle cx="5" cy="8" r="4" fill="currentColor" />
      <circle cx="5" cy="8" r="2" class="hole" />
      <template v-if="kind === 'line'">
        <circle cx="19" cy="8" r="4" fill="currentColor" />
        <circle cx="19" cy="8" r="2" class="hole" />
      </template>
      <path v-else :d="LIST_HEAD" fill="currentColor" />
    </template>
  </svg>
</template>

<style scoped>
.ao-mark {
  display: block;
  flex: 0 0 auto;
}

.hole {
  fill: var(--color-surface);
}
</style>
