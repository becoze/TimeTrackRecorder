<script setup lang="ts">
// One icon (V3.2 T26, CP-2): a glyph from the solid set, 16px, in the text colour. Always hidden
// from screen readers: an icon-only button names itself with `aria-label` and `title` (CHK-1).
import { computed } from "vue";
import { ICONS, type IconName } from "./iconSet";

const props = defineProps<{ name: IconName }>();

const glyph = computed(() => ICONS[props.name]);
</script>

<template>
  <svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <path :d="glyph.d" :fill-rule="glyph.rule ?? 'nonzero'" fill="currentColor" />
  </svg>
</template>

<style scoped>
.icon {
  display: block;
  flex: 0 0 auto;
}
</style>
