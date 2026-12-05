<script setup lang="ts">
// The Sort and Curve split buttons (V3.4 T67 Q13, Q17–Q20, Q27, Q30, Q32, Q33; CP-36), on Home's toolbar
// and in the sandbox header, left of the history buttons. The head runs the button's style on screen with
// one click; the ▾ beside it opens the rows, centred under the button and as wide as their content, with
// the undo history panel's pop. A row runs its style once and becomes the head, remembered per machine.
// Sort rows carry a preview switch (Q23, Q38; CP-37): the canvas shows the style without saving it;
// the switch, or Esc once no pop-up has taken it, ends it.
import { onMounted, onUnmounted, ref } from "vue";
import Icon from "../ui/Icon.vue";
import PopoverShell from "../ui/PopoverShell.vue";
import Switch from "../ui/Switch.vue";
import type { IconName } from "../ui/iconSet";
import { previewOf, runStyle, setStylePreview, useLastStyle } from "../../composables/canvasStyles";
import { overlayOwnsKeys } from "../../composables/keyGuard";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { styleById, stylesOf, type StyleId, type StyleKind } from "../../lib/timeline/canvasStyles";
import { toastMotionCssVars } from "../../lib/motion/toastMotion";

const props = defineProps<{ kind: StyleKind; historyKey: string }>();

const { lastStyle, setLastStyle } = useLastStyle(props.kind);
const { effectiveReduce } = useReduceMotion();
const open = ref(false);
const motionVars = toastMotionCssVars();

const TOPIC: Record<StyleKind, string> = { sort: "Sort", curve: "Curve" };
const GLYPH: Record<StyleId, IconName> = {
  pack: "straight-pack",
  dodge: "keep-dodge",
  metro: "compact-metro",
  paying: "turns-pay",
  trunks: "trunks-branches",
};

const label = (id: StyleId) => `${TOPIC[props.kind]} - ${styleById(id).name}`;

/** Runs a style on screen and makes it the head (Q18); a failed save keeps the old head. */
function run(id: StyleId) {
  open.value = false;
  if (id !== lastStyle.value) setLastStyle(id).catch((e: unknown) => console.error("Style choice save failed", e));
  runStyle(props.historyKey, id);
}

/** A row's preview switch: on shows that style (turning another off), off ends it. */
function togglePreview(id: StyleId, on: boolean) {
  setStylePreview(props.historyKey, on ? id : null);
}

/** Esc ends a preview, unless a pop-up or dialog took it first (its handler marks it handled). */
function onKeydown(e: KeyboardEvent) {
  if (e.key !== "Escape" || e.defaultPrevented || overlayOwnsKeys() || previewOf(props.historyKey) == null) return;
  e.preventDefault();
  setStylePreview(props.historyKey, null);
}

onMounted(() => {
  if (props.kind === "sort") window.addEventListener("keydown", onKeydown);
});
onUnmounted(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div class="split" :data-style-menu="kind">
    <button type="button" class="icon-btn head" :title="`${label(lastStyle)} (on screen)`" :aria-label="label(lastStyle)" @click="run(lastStyle)">
      <Icon :name="GLYPH[lastStyle]" />
    </button>
    <button
      type="button"
      class="icon-btn more"
      :class="{ 'more--on': open }"
      aria-haspopup="menu"
      :aria-expanded="open"
      :title="`More ${TOPIC[kind]} styles`"
      :aria-label="`More ${TOPIC[kind]} styles`"
      @click="open = !open"
    >
      <Icon name="chevron" />
    </button>
    <Transition name="pop-motion" :css="!effectiveReduce">
      <PopoverShell
        v-if="open"
        :guard="`[data-style-menu='${kind}']`"
        align="centre"
        fit
        class="pop"
        role="menu"
        :aria-label="`${TOPIC[kind]} styles`"
        :style="motionVars"
        @close="open = false"
      >
        <p class="head-row">
          <span class="topic">{{ TOPIC[kind] }}</span>
          <span v-if="kind === 'sort'" class="hint">Preview</span>
        </p>
        <ul class="list">
          <li
            v-for="s in stylesOf(kind)"
            :key="s.id"
            class="row"
            :class="{ 'row--current': s.id === lastStyle }"
            role="menuitem"
            tabindex="0"
            @click="run(s.id)"
            @keydown.enter.prevent="run(s.id)"
          >
            <Icon :name="GLYPH[s.id]" />
            <span class="name">{{ s.name }}</span>
            <Switch
              v-if="kind === 'sort'"
              small
              :model-value="previewOf(historyKey) === s.id"
              :label="`Preview ${s.name}: shows it, saves nothing`"
              @update:model-value="(on: boolean) => togglePreview(s.id, on)"
            />
          </li>
        </ul>
      </PopoverShell>
    </Transition>
  </div>
</template>

<style scoped src="../../styles/shared/icon-button.css"></style>
<style scoped src="../../styles/shared/rows.css"></style>
<style scoped src="../../styles/shared/pop-motion.css"></style>
<style scoped>
/* A 24px head joined to a 16px ▾ by a 1px gap, both on Base (Q32). */
.split {
  position: relative;
  flex: none;
  display: inline-flex;
  gap: 1px;
}

.icon-btn {
  height: var(--control-h);
}

.head {
  width: var(--control-h);
  border-start-end-radius: 0;
  border-end-end-radius: 0;
}

.more {
  width: var(--u-2);
  border-start-start-radius: 0;
  border-end-start-radius: 0;
}

/* An icon in an active state is Red (style.md §5): its rows are open. */
.more--on {
  color: var(--color-mark);
}

/* Measured at its content's width, not squeezed into the button's narrow wrapper; the grid core then
   rounds that up to whole squares (`fit`), so no row is cut and no scrollbar shows (Q33). */
.pop {
  width: max-content;
  padding: var(--u-1);
}

.pop-motion-enter-active {
  transform-origin: top center;
}

/* The pop's topic, and over Sort's switches a smaller hint, so the topic reads as the title (Q38). */
.head-row {
  display: flex;
  justify-content: space-between;
  gap: var(--u-2);
  margin: 0;
  padding: 0 var(--u-1);
  line-height: var(--control-h);
}

.hint {
  font-size: var(--size-label);
  color: var(--color-text-muted);
}

/* The topic: the label look (style.md §2). */
.topic {
  font-size: var(--size-label);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}

.row {
  align-items: center;
  padding: 0 var(--u-1);
  line-height: var(--control-h);
  white-space: nowrap;
}

.name {
  flex: 1;
  padding-right: var(--u-2);
}

/* The button's current style (Q30). */
.row--current .name {
  font-weight: 700;
}
</style>
