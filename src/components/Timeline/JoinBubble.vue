<script setup lang="ts">
// The join picker's bubble (V3.4 T65 Q16, Q105; T64 Q23; contract CP-32): a floating card where the
// ghost Line was pressed, in two rows: "Confirm join"; how far the clicked station moves, an Ink tick
// that joins and a cross that closes (V3.4 T76 Q7, Q10). Always inside the canvas: right of the press
// and above it, moved left or below as it must (`bubbleAt`). It opens from the press and folds back
// to it by the delete button's numbers (lib/motion/deleteMotion.ts; T76 Q9): revealed by a clip, then
// the tick and the cross fade and grow in, one after the other; reduced motion at once. The canvas
// keeps the focus, so its keys go on working.
import { computed, nextTick, ref, watch } from "vue";
import Icon from "../ui/Icon.vue";
import { bubbleAt } from "../../lib/layout/floatBox";
import { deleteMotionCssVars } from "../../lib/motion/deleteMotion";
import { prefersReducedMotion } from "../../lib/timeline/spring";

type BubbleView = { x: number; y: number; amount: string };

/** The space between the press and the bubble, and between the bubble and the canvas's edges, px (two units, one unit). */
const GAP = 16;
const MARGIN = 8;

const props = defineProps<{ view: BubbleView | null }>();

const emit = defineEmits<{ tick: []; cancel: [] }>();

const root = ref<HTMLElement | null>(null);
/** The last view shown, kept while the bubble folds back; the bubble stays mounted, so its opening runs. */
const shown = ref<BubbleView | null>(props.view);
/** Where it sits and opens from, measured once its text is in (null until then). */
const place = ref<{ left: number; top: number; origin: number; width: number } | null>(null);
const still = ref(prefersReducedMotion());
const open = computed(() => props.view != null && place.value != null);

async function measure(v: BubbleView) {
  await nextTick();
  const el = root.value;
  const area = el?.offsetParent as HTMLElement | null;
  if (!el || !area || props.view !== v) return;
  const box = { width: el.offsetWidth, height: el.offsetHeight };
  place.value = { ...bubbleAt(v, box, { width: area.clientWidth, height: area.clientHeight }, GAP, MARGIN), width: box.width };
}

watch(
  () => props.view,
  (v) => {
    if (!v) return;
    shown.value = v;
    still.value = prefersReducedMotion();
    place.value = null;
    void measure(v);
  },
  { immediate: true },
);

const style = computed(() => {
  const p = place.value;
  return {
    ...deleteMotionCssVars(still.value),
    transform: p ? `translate(${p.left}px, ${p.top}px)` : undefined,
    "--join-clip-l": p ? `${p.origin}px` : "0px",
    "--join-clip-r": p ? `${p.width - p.origin}px` : "100%",
  };
});
</script>

<template>
  <div
    ref="root"
    class="join-bubble surface-float"
    :class="{ 'join-bubble--open': open, 'confirm-open': open }"
    role="group"
    aria-label="Confirm join"
    :aria-hidden="!open || undefined"
    :style="style"
  >
    <span class="join-bubble__title">Confirm join</span>
    <span class="join-bubble__amount">{{ shown?.amount }}</span>
    <button
      type="button"
      tabindex="-1"
      class="confirm-btn confirm-btn--tick"
      aria-label="Join"
      title="Join"
      @pointerdown.prevent
      @click="emit('tick')"
    >
      <span class="confirm-face"><Icon name="success" /></span>
    </button>
    <button
      type="button"
      tabindex="-1"
      class="confirm-btn confirm-btn--cross confirm-btn--second"
      aria-label="Close"
      title="Close"
      @pointerdown.prevent
      @click="emit('cancel')"
    >
      <span class="confirm-face"><Icon name="close" /></span>
    </button>
  </div>
</template>

<style scoped src="../../styles/shared/confirm-pair.css"></style>

<style scoped>
/* Two rows: the title across, then the amount, the tick and the cross. Revealed from the press and
   folded back to it by a clip, not a width (CP-17; T76 Q9); placed by script (bubbleAt). */
.join-bubble {
  position: absolute;
  left: 0;
  top: 0;
  display: grid;
  grid-template-columns: 1fr auto auto;
  align-items: center;
  column-gap: var(--u-1);
  padding: var(--u-1);
  font-size: var(--size-body);
  line-height: var(--lh-body);
  white-space: nowrap;
  pointer-events: none;
  clip-path: inset(0 var(--join-clip-r) 0 var(--join-clip-l) round var(--radius-block));
  visibility: hidden;
  transition:
    clip-path var(--del-out-ms) var(--del-ease),
    visibility 0s linear var(--del-out-ms);
}

.join-bubble--open {
  pointer-events: auto;
  clip-path: inset(0 0 0 0 round var(--radius-block));
  visibility: visible;
  transition:
    clip-path var(--del-open-ms) var(--del-ease),
    visibility 0s;
}

.join-bubble__title {
  grid-column: 1 / -1;
}

.join-bubble__amount {
  color: var(--color-text-muted);
}

/* The tick, then the cross (styles/shared/confirm-pair.css), fade and grow in after the reveal starts;
   the tick a filled Ink face with a Paper check (T76 Q10; Red stays for deletes). */
.confirm-btn--tick .confirm-face {
  background: var(--color-accent);
  color: var(--color-on-accent);
}
</style>
