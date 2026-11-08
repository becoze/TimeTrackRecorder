<script setup lang="ts">
// One Library list row (V3.4 T55; Tags, Templates, Groups): a 32px row on the grid lines, the
// list's content centred in it at the left, a muted stat after it, the 6-dot grip at the right.
// Hover and open fill Base (style.md §5). The grip starts a drag (`gripDown`, for
// useListReorder) and moves the row one place with ↑ / ↓ (`nudge`). The host owns what a click
// on the row does, and passes data attributes for measuring through to the root.
import Icon from "../ui/Icon.vue";

withDefaults(
  defineProps<{
    /** The row's panel is showing. */
    open?: boolean;
    /** Show the grip (off where a list can't be reordered, e.g. the tag picker). */
    grip?: boolean;
    /** Hover and open fills (off in the tag picker, which marks a pick its own way). */
    fill?: boolean;
    /** Names the grip for screen readers ("Move Work"). */
    gripLabel?: string;
  }>(),
  { open: false, grip: true, fill: true, gripLabel: "Move" },
);

const emit = defineEmits<{
  gripDown: [e: PointerEvent];
  nudge: [dir: 1 | -1];
}>();

function onGripKey(e: KeyboardEvent) {
  if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
  e.preventDefault();
  emit("nudge", e.key === "ArrowUp" ? -1 : 1);
}
</script>

<template>
  <div class="lib-row" :class="{ 'lib-row--fill': fill, 'lib-row--open': fill && open }">
    <div class="lib-row__content"><slot /></div>
    <span v-if="$slots.stat" class="lib-row__stat"><slot name="stat" /></span>
    <button
      v-if="grip"
      type="button"
      class="lib-row__grip"
      :aria-label="`${gripLabel} (drag, or ↑ / ↓)`"
      :title="`${gripLabel} (drag, or ↑ / ↓)`"
      data-row-grip
      @pointerdown.stop="emit('gripDown', $event)"
      @click.stop
      @keydown="onGripKey"
    >
      <Icon name="grip" />
    </button>
  </div>
</template>

<style scoped>
.lib-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--u-1);
  min-height: var(--u-4);
  padding: 0 var(--u-1);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.lib-row--fill:hover,
.lib-row--open {
  background: var(--color-bg);
}
/* While a row is dragged the others don't react: no fill, no Ink grip (V3.4 T55 Q9). */
[data-reordering] .lib-row {
  pointer-events: none;
}
.lib-row__content {
  display: flex;
  align-items: center;
  gap: var(--u-1);
  flex: 0 1 auto;
  min-width: 0;
}
.lib-row__stat {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--color-text-muted);
  font-size: var(--size-body);
  font-variant-numeric: tabular-nums;
}
.lib-row__grip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  margin-left: auto;
  width: var(--u-3);
  height: var(--u-3);
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text-muted);
  cursor: grab;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.lib-row:hover .lib-row__grip,
.lib-row__grip:focus-visible {
  color: var(--color-text);
}
.lib-row__grip:focus-visible {
  outline-offset: -2px;
}
</style>
