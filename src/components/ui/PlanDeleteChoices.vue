<script setup lang="ts">
// A plan member's delete bubble (V3.4 T57 Q3): only this one, or the whole plan. One copy for the
// property editor and the station menus (V3.4 T70 Q3, Q13), so their choices can't drift.
const emit = defineEmits<{ choose: [choice: "one" | "all"] }>();
</script>

<template>
  <p class="bubble-title">This activity is in a plan</p>
  <div class="bubble-actions">
    <button type="button" class="btn-secondary" @click="emit('choose', 'one')">Only this one</button>
    <button type="button" class="btn-danger" @click="emit('choose', 'all')">Whole plan</button>
  </div>
</template>

<style scoped src="../../styles/shared/editor.css"></style>

<style scoped>
.bubble-title {
  margin: 0;
  font-weight: 700;
}
.bubble-actions {
  display: flex;
  gap: var(--u-1);
  margin-top: var(--u-1);
}
.btn-secondary:hover {
  background: var(--color-border);
}
</style>
