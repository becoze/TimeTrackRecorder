<script setup lang="ts">
import { nextTick, onMounted, onUpdated, ref, watch } from "vue";

const props = defineProps<{
  name: string;
  colour: string | null;
  active?: boolean;
}>();

const el = ref<HTMLElement | null>(null);
const tip = ref<string | undefined>();

function syncTip() {
  const n = el.value;
  tip.value = n && n.scrollWidth > n.clientWidth + 1 ? props.name : undefined;
}

onMounted(() => void nextTick(syncTip));
onUpdated(() => void nextTick(syncTip));
watch(() => props.name, () => void nextTick(syncTip));
</script>

<template>
  <span
    ref="el"
    class="cat-tag"
    :class="{ active }"
    :style="{ '--tag-colour': colour || 'var(--color-border)' }"
    :title="tip"
  >
    {{ name }}
  </span>
</template>

<style scoped>
.cat-tag {
  display: inline-block;
  max-width: 11rem;
  padding: 0.35rem 0.9rem;
  border-radius: 999px;
  border: 1px solid color-mix(in srgb, var(--tag-colour) 55%, var(--color-border));
  background: color-mix(in srgb, var(--tag-colour) 78%, var(--color-surface));
  color: var(--color-text);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  vertical-align: middle;
}

.cat-tag.active {
  box-shadow: 0 0 0 2px var(--color-surface), 0 0 0 3px var(--color-text);
}
</style>
