<script setup lang="ts">
import { computed, ref } from "vue";
import type { Template } from "../../lib/models/types";
import { GROUP_IMPORT_DURATION_MIN } from "../../lib/timeline/group";
import { formatDuration } from "../../lib/review/daySummary";

const props = defineProps<{ templates: Template[]; disabled: boolean }>();
const emit = defineEmits<{ pick: [id: number, at?: { x: number; y: number }] }>();
const query = ref("");
const filtered = computed(() => props.templates.filter(t => t.topic.toLowerCase().includes(query.value.trim().toLowerCase())));
const ghost = ref<{ x: number; y: number; topic: string }>();
let press: PointerEvent | null = null;
let dragged = false;

function start(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary) return;
  press = e;
  dragged = false;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function move(e: PointerEvent, topic: string) {
  if (!press || press.pointerId !== e.pointerId) return;
  if (!dragged && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < 5) return;
  dragged = true;
  ghost.value = { x: e.clientX, y: e.clientY, topic };
}
function end(e: PointerEvent, id: number) {
  if (press?.pointerId === e.pointerId && dragged) emit("pick", id, { x: e.clientX, y: e.clientY });
  press = null;
  ghost.value = undefined;
}
</script>

<template>
  <section class="shelf" aria-label="Templates">
    <h2>Templates</h2>
    <input v-model="query" type="search" placeholder="Search Templates" aria-label="Search Templates" />
    <p>{{ templates.length ? 'Click to append or drag onto the timeline.' : 'Save a member as a Template to reuse it here.' }}</p>
    <div class="entries panel-scroll">
      <button v-for="t in filtered" :key="t.uuid" :disabled="disabled" :title="t.topic"
        @pointerdown="start" @pointermove="move($event, t.topic)" @pointerup="end($event, t.id)"
        @lostpointercapture="press = null; ghost = undefined"
        @click="(!dragged || !$event.detail) && emit('pick', t.id)">
        <i :style="{ background: t.colour }" /><strong>{{ t.topic }}</strong>
        <span>{{ formatDuration(t.duration_min ?? GROUP_IMPORT_DURATION_MIN) }}</span>
      </button>
      <p v-if="query && !filtered.length">No matches.</p>
    </div>
    <slot />
    <Teleport to="body">
      <span v-if="ghost" class="drag surface-float" :style="{ left: ghost.x + 'px', top: ghost.y + 'px' }">{{ ghost.topic }}</span>
    </Teleport>
  </section>
</template>

<style scoped>
.shelf { min-width: 0; container-type: inline-size; font-size: var(--size-body); display: flex; flex-direction: column; min-height: 0; padding: var(--pad) var(--u-1); flex: 1; gap: var(--u-1); }
h2 { margin: 0; font-size: var(--size-section); }
input, button { width: 100%; font: inherit; min-height: var(--u-4); border-radius: var(--radius-control); corner-shape: var(--corner-shape); text-align: left; }
input, button:hover { background: var(--color-bg); }
input { padding: 0 var(--u-1); }
p, span { margin: 0; font-size: var(--size-label); color: var(--color-text-muted); }
.entries { flex: 1; overflow: auto; }
.entries button { display: grid; grid-template-columns: auto minmax(0, 1fr); row-gap: 0; padding: var(--gap); }
.entries i { grid-row: span 2; }
.shelf :slotted(.segment) { align-self: center; }
@container (max-width: 152px) {
  .shelf > p { display: none; }
  .entries button { padding-inline: 0; }
  input { font-size: var(--size-label); }
}
button { background: transparent; color: inherit; display: flex; gap: var(--u-1); align-items: center; cursor: grab; touch-action: none; }
strong { flex: 1; white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
i { width: var(--u-1); height: var(--u-2); border-radius: var(--radius-control); corner-shape: var(--corner-shape); flex-shrink: 0; }
.drag { position: fixed; pointer-events: none; z-index: 100; padding: var(--u-1); }
</style>
