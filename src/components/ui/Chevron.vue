<script setup lang="ts">
defineProps<{
  dir: "down" | "right" | "up";
}>();
</script>

<template>
  <svg
    class="chev-icon"
    :class="dir"
    viewBox="0 0 16 16"
    aria-hidden="true"
  >
    <polyline
      points="3.5,5.5 8,10.5 12.5,5.5"
      fill="none"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="butt"
      stroke-linejoin="miter"
    />
  </svg>
</template>

<style scoped>
.chev-icon {
  width: 1em;
  height: 1em;
  display: block;
  flex: 0 0 auto;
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
</style>
