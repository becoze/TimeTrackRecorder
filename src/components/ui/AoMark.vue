<script setup lang="ts">
// An activity's mark off the canvas (V3.2 T26, blueprint §8 Set A), 24 × 16 in the activity's colour:
// Line ring–bar–ring, Dot one ring, Doing ring–bar–arrowhead (a solid notched arrowhead, our own
// drawing after rare-ui's railtoc plane; approved on the judge sheet 2026-11-02). Holes take the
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
        d="M22.658 7.329L15.342 3.671Q14 3 14.562 4.391L16.02 8L14.562 11.609Q14 13 15.342 12.329L22.658 8.671Q24 8 22.658 7.329Z"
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
