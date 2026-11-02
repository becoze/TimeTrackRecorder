<script setup lang="ts">
// An empty list at card level (V3.2 T26 Q7, blueprint §8): one 48px Grey disc above the text.
// Pop-up lists keep text only.
</script>

<template>
  <div class="empty-state">
    <span class="disc" aria-hidden="true" />
    <p class="text"><slot /></p>
  </div>
</template>

<style scoped>
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--u-2);
}

.disc {
  width: calc(var(--unit) * 6);
  height: calc(var(--unit) * 6);
  border-radius: 50%;
  background: var(--color-text-muted);
}

.text {
  margin: 0;
  font-size: var(--size-body);
  line-height: var(--lh-body);
  color: var(--color-text-muted);
}
</style>
