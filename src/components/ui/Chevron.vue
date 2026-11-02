<script setup lang="ts">
// The chevron (V3.2 T26): the set's chevron glyph turned to point down, right, up or left; the turn
// animates unless motion is reduced.
import Icon from "./Icon.vue";

defineProps<{
  dir: "down" | "right" | "up" | "left";
}>();
</script>

<template>
  <Icon name="chevron" class="chev-icon" :class="dir" />
</template>

<style scoped>
.chev-icon {
  transition: transform 0.3s cubic-bezier(0.16, 1, 0.3, 1);
}
@media (prefers-reduced-motion: reduce) {
  .chev-icon {
    transition: none;
  }
}
.chev-icon.right {
  transform: rotate(-90deg);
}
.chev-icon.up {
  transform: rotate(180deg);
}
.chev-icon.left {
  transform: rotate(90deg);
}
</style>
