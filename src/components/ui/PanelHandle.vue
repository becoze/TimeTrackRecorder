<script setup lang="ts">
// One overlay for the panel under the pointer or in use. The scroll host keeps its full width.
import { onMounted, onUnmounted, ref } from "vue";

const thumb = ref<HTMLElement>();
const shown = ref(false);
let host: HTMLElement | null = null;
let timer: number;
let drag: { y: number; top: number } | null = null;
let ratio = 1;
const resize = new ResizeObserver(place);

function place() {
  const el = host;
  const bar = thumb.value;
  if (!el || !bar) return;
  const rect = el.getBoundingClientRect();
  const range = el.scrollHeight - el.clientHeight;
  const track = el.clientHeight - 16;
  shown.value = el.isConnected && range > 1 && track > 32;
  if (!shown.value) return;
  const size = Math.max(32, track * el.clientHeight / el.scrollHeight);
  ratio = range / (track - size);
  bar.style.height = size + "px";
  bar.style.transform = `translate(${rect.right - 12}px, ${rect.top + 8 + el.scrollTop / ratio}px)`;
}
function hide() {
  if (drag) return;
  shown.value = false;
  resize.disconnect();
  host = null;
}
function reveal(e: Event) {
  if (drag || !(e.target instanceof Element)) return;
  if (e.target === thumb.value) { window.clearTimeout(timer); return; }
  const el = e.target.closest<HTMLElement>(".panel-scroll");
  if (e.type === "scroll" && el !== e.target) {
    if (host && e.target.contains(host)) hide();
    return;
  }
  if (!el) { hide(); return; }
  if (el !== host) {
    resize.disconnect();
    host = el;
    resize.observe(el);
    for (const child of el.children) resize.observe(child);
  }
  place();
  window.clearTimeout(timer);
  timer = window.setTimeout(hide, 1400);
}
function grab(e: PointerEvent) {
  if (!host) return;
  window.clearTimeout(timer);
  thumb.value?.setPointerCapture(e.pointerId);
  drag = { y: e.clientY, top: host.scrollTop };
}
function move(e: PointerEvent) {
  if (!drag || !host) return;
  host.scrollTop = drag.top + (e.clientY - drag.y) * ratio;
  place();
}
function release() {
  drag = null;
  timer = window.setTimeout(hide, 900);
}
const events = ["pointerover", "scroll", "focusin"];
onMounted(() => {
  for (const event of events) document.addEventListener(event, reveal, true);
  window.addEventListener("resize", hide);
  window.addEventListener("blur", hide);
  document.documentElement.addEventListener("pointerleave", hide);
});
onUnmounted(() => {
  for (const event of events) document.removeEventListener(event, reveal, true);
  window.removeEventListener("resize", hide);
  window.removeEventListener("blur", hide);
  document.documentElement.removeEventListener("pointerleave", hide);
  window.clearTimeout(timer);
  resize.disconnect();
});
</script>

<template>
  <div ref="thumb" class="panel-handle" :class="{ shown }" aria-hidden="true"
    @pointerdown.prevent="grab" @pointermove="move" @lostpointercapture="release" />
</template>

<style scoped>
.panel-handle {
  position: fixed;
  inset: 0 auto auto 0;
  z-index: 26;
  width: 12px;
  border-inline: 4px solid transparent;
  border-radius: 999px;
  touch-action: none;
  background: color-mix(in srgb, var(--color-text-muted) 62%, transparent) content-box;
  pointer-events: none;
  opacity: 0;
}
[data-still] .panel-handle { transition: none; }
.panel-handle { transition: opacity 160ms ease, border-width 120ms ease; }
.shown { opacity: 1; pointer-events: auto; }
.shown:is(:hover, :active) { border-width: 2px; background-color: var(--color-text-muted); }
</style>
