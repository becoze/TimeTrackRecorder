<script setup lang="ts">
// An activity's mark off the canvas (V3.2 T26, blueprint §8 Set A), 24 × 16 in the activity's colour:
// Line ring–bar–ring, Dot one ring, Doing ring–bar–arrowhead (a solid notched arrowhead, our own
// drawing after rare-ui's railtoc plane; approved on the judge sheet 2026-11-02; corners 2.5px, T51 U2). Holes take the
// surface colour, so a zebra row that sets `--color-surface` gets matching holes. Kind from
// `aoKind` / `memberKind`.
import type { AoKind } from "../../lib/timeline/aoInterval";

defineProps<{
  kind: AoKind;
  colour: string | null;
}>();
</script>

<template>
  <svg
    class="ao-mark"
    viewBox="0 0 24 16"
    width="24"
    height="16"
    aria-hidden="true"
    focusable="false"
    :style="{ color: colour || 'var(--color-text-muted)' }"
  >
    <template v-if="kind === 'dot'">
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
      <path
        v-else
        d="M21.764 6.882L16.236 4.118Q14 3 14.936 5.318L16.02 8L14.936 10.682Q14 13 16.236 11.882L21.764 9.118Q24 8 21.764 6.882Z"
        fill="currentColor"
      />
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
