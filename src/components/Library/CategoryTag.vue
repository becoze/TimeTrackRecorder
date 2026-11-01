<script setup lang="ts">
import { nextTick, onMounted, onUpdated, ref, watch } from "vue";

const props = defineProps<{
  name: string;
  colour: string | null;
  active?: boolean;
  clearable?: boolean;
}>();

const emit = defineEmits<{
  clear: [];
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
    <svg class="hash" viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
      <path
        d="M5 1.2L4.2 10.8M7.8 1.2L7 10.8M2.1 4.4h8.2M1.7 7.6h8.2"
        fill="none"
        stroke="currentColor"
        stroke-width="1.35"
        stroke-linecap="round"
      />
    </svg>
    <span class="name">{{ name }}</span>
    <button
      v-if="clearable"
      type="button"
      class="clear"
      :aria-label="`Remove ${name}`"
      @click.stop="emit('clear')"
    >
      ×
    </button>
  </span>
</template>

<style scoped>
.cat-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 11rem;
  height: var(--control-h);
  padding: 0 var(--u-1);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: color-mix(in srgb, var(--tag-colour) 50%, var(--color-surface));
  color: var(--color-text);
  font-size: var(--size-body);
  font-weight: 400;
  line-height: 1.2;
  vertical-align: middle;
}
.hash {
  flex: 0 0 auto;
  display: block;
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.clear {
  flex: 0 0 auto;
  margin: 0 -2px 0 1px;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: var(--size-body);
  line-height: 1;
  cursor: pointer;
  position: relative;
}
.clear::after {
  content: "";
  position: absolute;
  inset: -5px -8px;
}

.cat-tag.active {
  box-shadow: 0 0 0 2px var(--color-surface), 0 0 0 3px var(--color-text);
}
</style>
