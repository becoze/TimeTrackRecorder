<script setup lang="ts">
// The Sort button (V3.4 T66 Q7, Q26): one icon button on Home's toolbar and in the sandbox header,
// left of the history buttons; it opens a two-row list, "On screen" and "This day", through the one
// pop-up shell. A pick runs the Sort of the canvas under `historyKey` (composables/canvasSort.ts).
import { ref } from "vue";
import Icon from "../ui/Icon.vue";
import PopoverShell from "../ui/PopoverShell.vue";
import { runSort, type SortScope } from "../../composables/canvasSort";

const props = defineProps<{ historyKey: string }>();

const open = ref(false);

const SCOPES: { scope: SortScope; label: string }[] = [
  { scope: "screen", label: "On screen" },
  { scope: "day", label: "This day" },
];

function pick(scope: SortScope) {
  open.value = false;
  runSort(props.historyKey, scope);
}
</script>

<template>
  <div class="sort-wrap" data-sort-menu>
    <button
      type="button"
      class="icon-btn"
      :class="{ 'icon-btn--on': open }"
      aria-haspopup="menu"
      :aria-expanded="open"
      title="Sort"
      aria-label="Sort"
      @click="open = !open"
    >
      <Icon name="sort" />
    </button>
    <PopoverShell v-if="open" guard="[data-sort-menu]" class="pop list-pop" role="menu" aria-label="Sort" @close="open = false">
      <ul class="list">
        <li v-for="s in SCOPES" :key="s.scope" class="row" role="menuitem" tabindex="0" @click="pick(s.scope)" @keydown.enter.prevent="pick(s.scope)">
          {{ s.label }}
        </li>
      </ul>
    </PopoverShell>
  </div>
</template>

<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped src="../../styles/shared/rows.css"></style>
<style scoped src="../../styles/shared/popover-list.css"></style>
<style scoped>
.sort-wrap {
  position: relative;
  flex: none;
}

.icon-btn {
  width: var(--control-h);
  height: var(--control-h);
}

/* An icon in an active state is Red (style.md §5): its menu is open. */
.icon-btn--on {
  color: var(--color-mark);
}
</style>
