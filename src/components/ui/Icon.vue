<script setup lang="ts">
// One icon (V3.2 T26, CP-2): a glyph from the solid set, 16px, in the text colour. Always hidden
// from screen readers: an icon-only button names itself with `aria-label` and `title` (CHK-1).
// `morph` (V3.4 T52): a change of `name` between two glyphs with the same path commands blends the
// shape (CSS `d`) over `--icon-morph-ms` / `--icon-morph-ease`, set by the parent; unset, it swaps.
import { computed } from "vue";
import { ICONS, type IconName } from "./iconSet";

const props = defineProps<{ name: IconName; morph?: boolean }>();

const glyph = computed(() => ICONS[props.name]);
const morphStyle = computed(() => (props.morph ? { d: `path("${glyph.value.d}")` } : undefined));
</script>

<template>
  <svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path
      :d="glyph.d"
      :fill-rule="glyph.rule ?? 'nonzero'"
      fill="currentColor"
      :class="{ 'icon--morph': morph }"
      :style="morphStyle"
    />
  </svg>
</template>

<style scoped>
.icon {
  display: block;
  flex: 0 0 auto;
}
.icon--morph {
  transition: d var(--icon-morph-ms, 0ms) var(--icon-morph-ease, linear);
}
</style>
