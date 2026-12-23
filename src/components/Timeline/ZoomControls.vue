<script setup lang="ts">
import { computed, ref, watch } from "vue";
import Icon from "../ui/Icon.vue";
import ZoomPresetMenu from "./ZoomPresetMenu.vue";
import { useTimelineViewport } from "../../composables/useTimelineViewport";
import { useGroupSandboxCamera } from "../../composables/useGroupSandboxCamera";

const props = defineProps<{ sandbox?: boolean; disabled?: boolean }>();
const home = useTimelineViewport();
const sandbox = useGroupSandboxCamera();
const camera = computed(() => props.sandbox ? sandbox : home);
const presetsOpen = ref(false);
const zoomControlsEnabled = computed(() => !props.disabled && !camera.value.dayPickActive.value);
watch([camera, zoomControlsEnabled], () => { presetsOpen.value = false; });

function onZoomPreset(percent: number) {
  presetsOpen.value = false;
  if (zoomControlsEnabled.value) camera.value.setZoom(percent);
}
</script>

<template>
  <div class="zoom-controls">
    <button
      type="button"
      class="btn btn-icon"
      title="Zoom out"
      :disabled="!zoomControlsEnabled"
      @click="camera.nudgeZoom(-1)"
    >
      <Icon name="minus" />
    </button>
    <div
      v-if="zoomControlsEnabled"
      class="zoom-presets"
      data-zoom-menu
    >
      <button
        type="button"
        class="btn zoom-pct"
        title="Zoom presets"
        aria-haspopup="menu"
        :aria-expanded="presetsOpen"
        :disabled="!zoomControlsEnabled"
        @click="presetsOpen = !presetsOpen"
      >
        {{ Math.round(camera.zoomTarget.value) }}%
      </button>
      <ZoomPresetMenu
        :open="presetsOpen && zoomControlsEnabled"
        :zoom="camera.zoomTarget.value"
        :presets="camera.zoomPresets"
        guard="[data-zoom-menu]"
        @pick="onZoomPreset"
        @close="presetsOpen = false"
      />
    </div>
    <span
      v-else
      class="zoom-pct-spacer"
      aria-hidden="true"
    />
    <button
      type="button"
      class="btn btn-icon"
      title="Zoom in"
      :disabled="!zoomControlsEnabled"
      @click="camera.nudgeZoom(1)"
    >
      <Icon name="plus" />
    </button>
  </div>
</template>

<style scoped src="../../styles/shared/toolbar-button.css"></style>
<style scoped>
.zoom-controls {
  display: flex;
  gap: var(--u-1);
  align-items: center;
}
/* Icon-only buttons are squares (T24 corners Q5), as tall as the toolbar's other buttons:
   4px padding top and bottom around the 16px line. A flex item can't take aspect-ratio here. */
.btn-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
}
.btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.zoom-presets {
  position: relative;
  flex: none;
}

.zoom-pct {
  min-width: 3.5rem;
  font-variant-numeric: tabular-nums;
  color: var(--color-text-muted);
  font-size: var(--size-body);
}

.zoom-pct-spacer {
  display: inline-block;
  min-width: 3.5rem;
}

</style>
