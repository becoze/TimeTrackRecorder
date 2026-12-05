<script setup lang="ts" generic="S extends IconSetName = 'app'">
// One icon (V3.2 T26, CP-2): a glyph from a solid set, 16px, in the text colour. `set` names the set
// (V3.4 T66, CP-34): `app` by default, `canvas` for the station menus; `name` is checked against it. Always hidden
// from screen readers: an icon-only button names itself with `aria-label` and `title` (CHK-1).
// `morph` (V3.4 T52): a change of `name` between two glyphs with the same path commands blends the
// shape (CSS `d`) over `--icon-morph-ms` / `--icon-morph-ease`, set by the parent; unset, it swaps.
// A glyph with parts (the trash, V3.4 T57) draws one path per part, the same shape.
import { computed } from "vue";
import { ICON_SETS, type Glyph, type IconName, type IconSetName } from "./iconSet";

const props = defineProps<{ name: IconName<S>; set?: S; morph?: boolean }>();

const glyph = computed(() => (ICON_SETS[props.set ?? "app"] as Record<string, Glyph>)[props.name]);
const morphStyle = computed(() => (props.morph ? { d: `path("${glyph.value.d}")` } : undefined));
</script>

<template>
  <svg class="icon" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <template v-if="glyph.parts && !morph">
      <path
        v-for="part in glyph.parts"
        :key="part.name"
        :class="`icon__part icon__part--${part.name}`"
        :d="part.d"
        :fill-rule="part.rule ?? 'nonzero'"
        fill="currentColor"
      />
    </template>
    <path
      v-else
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
