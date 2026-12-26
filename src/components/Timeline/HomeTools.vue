<script setup lang="ts">
import HistoryControls from "./HistoryControls.vue";
import StyleButton from "./StyleButton.vue";
import ZoomControls from "./ZoomControls.vue";
import Icon from "../ui/Icon.vue";
import { HOME_HISTORY } from "../../composables/canvasHistory";

const props = defineProps<{ groupKey?: string }>();
const compact = defineModel<boolean>("compact", { required: true });
</script>

<template>
  <section class="map-tools" aria-label="Map controls">
    <div class="arrange">
      <button type="button" class="icon-btn layout-toggle" :aria-pressed="compact"
        :title="groupKey ? (compact ? 'Restore full Templates' : 'Compact Templates and move controls left') : compact ? 'Restore full activities' : 'Compact activities and move controls left'"
        :aria-label="groupKey ? 'Compact Templates' : 'Compact activities'" @click="compact = !compact">
        <Icon name="chevron" />
      </button>
      <StyleButton kind="sort" :history-key="props.groupKey ?? HOME_HISTORY" />
      <StyleButton kind="curve" :history-key="props.groupKey ?? HOME_HISTORY" />
    </div>
    <HistoryControls :history-key="props.groupKey ?? HOME_HISTORY" />
    <ZoomControls :sandbox="!!groupKey" />
  </section>
</template>

<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped>
.map-tools {
  display: flex;
  flex-direction: column;
  gap: var(--u-2);
  padding: var(--u-2);
  color: var(--color-text-muted);
}
.map-tools > * {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: center;
  justify-items: center;
  gap: 0;
}
.map-tools :deep(.icon-btn),
.map-tools :deep(.btn) {
  min-width: var(--u-4);
  height: var(--u-4);
  background: transparent;
  color: inherit;
}
.map-tools :deep(.more) {
  min-width: var(--u-2);
}
.map-tools :deep(.split) { display: inline-flex; }
.map-tools :deep(.more .icon) { width: calc(var(--unit) * 1.5); }
.map-tools :deep(.more--on),
.map-tools :deep(.toggle--on) { color: var(--color-mark); }
.map-tools :deep(button:enabled:hover) {
  background: var(--color-bg);
  color: var(--color-text);
}
.map-tools :deep(.pop),
.map-tools :deep(.history-panel) {
  color: var(--color-text);
  transform-origin: var(--pop-origin, bottom center);
}
.layout-toggle .icon { transform: rotate(90deg); }
.vertical .layout-toggle .icon { transform: rotate(-90deg); }

/* The panel stays open while the map is used. Anchor above the lower row or beside the left rail. */
.map-tools :deep(.history-panel) {
  top: auto;
  bottom: calc(100% + var(--gap));
  right: auto;
  left: -144px;
  transform-origin: bottom right;
}
.vertical {
  align-items: center;
  gap: var(--u-4);
  padding-inline: 0;
  overflow: visible;
}
.vertical > * {
  grid-template-columns: auto;
  gap: var(--u-1);
}
.vertical :deep(.history-panel) {
  left: calc(100% + var(--u-3));
  right: auto;
  top: auto;
  bottom: calc(-1 * var(--gap));
  transform-origin: left bottom;
}
.vertical :deep(.list-pop) { max-height: min(38vh, calc(8 * var(--u-4))); }
.vertical :deep(.zoom-pct) { padding: 0; }
@media (max-width: 1119px), (max-height: 680px) {
  .map-tools { gap: var(--u-1); padding: var(--u-1); }
}
</style>
