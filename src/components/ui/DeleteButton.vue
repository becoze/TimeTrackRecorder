<script setup lang="ts">
// The delete button (V3.4 T57; after rare-ui's delete button, its numbers in lib/motion/
// deleteMotion.ts): a trash whose lid lifts open while a cross and a Red tick open after it, the
// group centred on the trash (or ending at it, `align="end"`) and kept inside its container, so the
// trash slides as it opens (Update Q15). The trash's own box never changes size: everything else
// floats over the neighbours (CP-17). The tick is the confirm, so there is no dialog (Q2). An
// optional bubble (the `#bubble` slot, given `confirm` and `cancel`) floats on `bubbleSide`, or the
// other side when there is no room (Q2b, Q6). Focus opens on the cross (Q10); Esc, a press outside
// or Tab out cancel; the host may vanish on confirm (Q11). On the canvas (V3.4 T70 Q6, Q7): `look="bare"`,
// the canvas set's trash (`set="canvas"`), opening from the trash to the right (`align="start"`).
import { computed, nextTick, onBeforeUnmount, ref, useId, useSlots } from "vue";
import Icon from "./Icon.vue";
import { clippingArea } from "../../composables/usePickerShell";
import { useDismiss } from "../../composables/useDismiss";
import { bubbleAbove, groupStart, keepInside } from "../../lib/layout/floatBox";
import { DELETE_HOLD_MS, DELETE_MS, deleteMotionCssVars, type TrashSet } from "../../lib/motion/deleteMotion";
import { prefersReducedMotion } from "../../lib/timeline/spring";

/** The group and the bubble stay this far inside their container, px (one unit). */
const MARGIN = 8;

const props = withDefaults(
  defineProps<{
    /** Names the trash ("Delete tag"). */
    label: string;
    /** `end`: the group ends at the trash (a neighbour on its right, the group header); `start`: it starts there, the trash still (the station menus). */
    align?: "center" | "end" | "start";
    /** The container to stay inside (a selector for an ancestor); default: the scrolling pane. */
    within?: string;
    /** Off when the bubble's own buttons are the confirm (a plan member, Q3). */
    tick?: boolean;
    /** The bubble's side when it fits; else the other (Q6: above at an editor's foot). */
    bubbleSide?: "below" | "above";
    /** `on-colour`: the trash on an activity's colour (the property editor's band, T59 Q8). */
    look?: "plain" | "on-colour" | "bare";
    /** The trash's icon set: `canvas` on the canvas (V3.4 T70 Q16). */
    set?: TrashSet;
    /** Greyed, as a station menu's button in junction mode. */
    disabled?: boolean;
  }>(),
  { align: "center", within: undefined, tick: true, bubbleSide: "below", look: "plain", set: "app", disabled: false },
);

const emit = defineEmits<{
  /** Deleting: the tick, or a bubble button's `confirm(choice)`. */
  confirm: [choice?: string];
  cancel: [];
  /** Opening (true) and closing (false): a neighbour may make room (the group header's name). */
  /** Open or closed; `reach`, how far the open group runs left of the trash, px (CHK-3). */
  open: [open: boolean, reach: number];
}>();

const slots = useSlots();
const root = ref<HTMLElement | null>(null);
const stripEl = ref<HTMLElement | null>(null);
const trashEl = ref<HTMLButtonElement | null>(null);
const crossEl = ref<HTMLButtonElement | null>(null);
const tickEl = ref<HTMLButtonElement | null>(null);
const bubbleEl = ref<HTMLElement | null>(null);
const tailEl = ref<HTMLElement | null>(null);
const bubbleId = useId();

const isOpen = ref(false);
/** The trash's glyph; on a colour, a second one in the band's colour to crossfade with (T59 S6.4). */
const glyphLayers = computed(() => (props.look === "on-colour" ? ["under", "on"] : ["under"]));
/** Above its neighbours while open and while folding back. */
const raised = ref(false);
/** What the trash shows after closing: the deleted check, or the cancel squash. */
const status = ref<"idle" | "deleted" | "kept">("idle");
const still = ref(prefersReducedMotion());
const above = ref(false);
/** Laying down the closed clip for a new place without the fold-back transition running to it. */
const placing = ref(false);
/** Where the group and the bubble go, px from the trash's left; the strip's closed clip (a line). */
const geo = ref({ x: 0, clipL: 0, clipR: 0, bubbleX: 0, tailX: 0 });
const timers: ReturnType<typeof setTimeout>[] = [];

const style = computed(() => ({
  ...deleteMotionCssVars(still.value, props.set),
  "--del-x": `${geo.value.x}px`,
  "--del-clip-l": `${geo.value.clipL}px`,
  "--del-clip-r": `${geo.value.clipR}px`,
  "--del-bubble-x": `${geo.value.bubbleX}px`,
  "--del-tail-x": `${geo.value.tailX}px`,
}));

const dismissal = useDismiss({
  inside: (t) => root.value?.contains(t) ?? false,
  dismiss: (by) => cancel(by === "key"),
  stop: true,
});

function later(ms: number, fn: () => void) {
  timers.push(setTimeout(fn, still.value ? 0 : ms));
}

function rest(after: "deleted" | "kept") {
  later(DELETE_HOLD_MS[after], () => {
    if (status.value === after) status.value = "idle";
  });
}

/** The tail's x in the bubble: under the tick, or the cross when there is no tick. */
function tailAt(groupX: number, bubbleX: number): number {
  const aim = tickEl.value ?? crossEl.value;
  const centre = aim ? aim.offsetLeft + aim.offsetWidth / 2 : 0;
  return groupX - bubbleX + centre - (tailEl.value?.offsetWidth ?? 0) / 2;
}

/** Where the group, the bubble and its tail go, from the trash, the container and the pane. */
function measure() {
  const el = root.value;
  const strip = stripEl.value;
  if (!el || !strip) return;
  const r = el.getBoundingClientRect();
  const pane = clippingArea(el);
  const area = (props.within ? el.closest(props.within)?.getBoundingClientRect() : null) ?? pane;
  const width = strip.offsetWidth;
  const x = keepInside(groupStart(r.width, width, props.align), width, r.left, area, MARGIN);
  // Closed, the strip is the trash's own box: it grows out from the trash's edges and folds back to
  // them, so no clip edge crosses the trash (developer, T59 S6.5; on a colour it also fades).
  const next = { x, clipL: -x, clipR: width + x - r.width, bubbleX: x, tailX: 0 };
  const bubble = bubbleEl.value;
  if (bubble) {
    next.bubbleX = keepInside(x, bubble.offsetWidth, r.left, area, MARGIN);
    next.tailX = tailAt(x, next.bubbleX);
    above.value = bubbleAbove(r, pane, bubble.offsetHeight, MARGIN, props.bubbleSide);
  }
  geo.value = next;
}

/** Opens the cross and tick (the trash, or the editor's Delete key). */
async function open() {
  if (isOpen.value) return;
  still.value = prefersReducedMotion();
  status.value = "idle";
  // The closed clip must be in place, at once, before the open one, or the reveal has nothing to
  // run from (motion check: its fold-back transition was still running toward it).
  placing.value = true;
  measure();
  await nextTick();
  void root.value?.offsetWidth;
  placing.value = false;
  isOpen.value = true;
  raised.value = true;
  dismissal.listen(true);
  emit("open", true, Math.max(0, -geo.value.x));
  void nextTick(() => crossEl.value?.focus());
}

function close() {
  isOpen.value = false;
  dismissal.listen(false);
  emit("open", false, 0);
  later(DELETE_MS.out, () => {
    if (!isOpen.value) raised.value = false;
  });
}

function cancel(refocus: boolean) {
  if (!isOpen.value) return;
  close();
  status.value = "kept";
  rest("kept");
  emit("cancel");
  if (refocus) trashEl.value?.focus();
}

function confirm(choice?: string) {
  if (!isOpen.value) return;
  close();
  status.value = "deleted";
  rest("deleted");
  emit("confirm", choice);
}

function onTrash() {
  if (isOpen.value) cancel(false);
  else void open();
}

/** Tab out cancels; a click on the bubble's text (focus to nowhere) does not. */
function onFocusOut(e: FocusEvent) {
  const next = e.relatedTarget;
  if (isOpen.value && next instanceof Node && !root.value?.contains(next)) cancel(false);
}

/** ← / → step through the cross, the tick and the bubble's buttons. */
function onKeydown(e: KeyboardEvent) {
  if (!isOpen.value || (e.key !== "ArrowLeft" && e.key !== "ArrowRight")) return;
  const list = [...(root.value?.querySelectorAll<HTMLElement>(".del__strip button, .del__bubble button") ?? [])];
  const at = list.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  e.preventDefault();
  const step = e.key === "ArrowRight" ? 1 : -1;
  list[Math.min(Math.max(at + step, 0), list.length - 1)].focus();
}

onBeforeUnmount(() => {
  for (const t of timers) clearTimeout(t);
  dismissal.listen(false);
});

defineExpose({ open });
</script>

<template>
  <div
    ref="root"
    class="del"
    :class="{
      'del--open': isOpen,
      'del--placing': placing,
      'del--raised': raised,
      'del--kept': status === 'kept',
      'del--above': above,
      'del--no-tick': !tick,
      'del--on-colour': look === 'on-colour',
      'del--bare': look === 'bare',
    }"
    :style="style"
    @focusout="onFocusOut"
    @keydown="onKeydown"
  >
    <div ref="stripEl" class="del__strip" role="group" :aria-label="`${label}?`">
      <button ref="crossEl" type="button" class="del__btn del__cross" aria-label="Cancel" title="Cancel" @click="cancel(true)">
        <span class="del__face"><Icon name="close" /></span>
      </button>
      <button
        v-if="tick"
        ref="tickEl"
        type="button"
        class="del__btn del__tick"
        :aria-label="label"
        :title="label"
        :aria-describedby="slots.bubble ? bubbleId : undefined"
        @click="confirm()"
      >
        <span class="del__face"><Icon name="success" /></span>
      </button>
    </div>
    <button
      ref="trashEl"
      type="button"
      class="icon-btn del__trash"
      :aria-label="label"
      :title="label"
      :aria-expanded="isOpen"
      :disabled="disabled"
      @click="onTrash"
    >
      <span
        v-for="layer in glyphLayers"
        :key="layer"
        class="del__glyph"
        :class="`del__glyph--${layer}`"
        :aria-hidden="layer === 'on' || undefined"
      >
        <Transition name="del-swap" mode="out-in">
          <Icon v-if="status === 'deleted'" key="done" name="success" class="del__done" />
          <Icon v-else key="trash" :set="set" name="trash" />
        </Transition>
      </span>
    </button>
    <div v-if="slots.bubble" :id="bubbleId" ref="bubbleEl" class="del__bubble surface-float">
      <span ref="tailEl" class="del__tail" aria-hidden="true" />
      <slot name="bubble" :confirm="confirm" :cancel="() => cancel(true)" />
    </div>
  </div>
</template>

<style scoped src="../../styles/shared/icon-button.css"></style>

<style scoped>
/* The trash keeps its own box (CP-17); everything else floats from it. One control height: the
   trash, the cross and the tick; the strip spans them, trash first, with an 8px gap before the
   tick. --del-x and the clips come from script (measure()). */
.del {
  --del-h: var(--control-h);
  --del-from: calc(var(--u-1) * -0.75);
  position: relative;
  flex: none;
  width: var(--del-h);
  height: var(--del-h);
}
.del--raised {
  z-index: 12;
}
/* The trash slides to the group's start as it opens (Update Q15). */
.del__trash {
  position: relative;
  z-index: 1;
  width: var(--del-h);
  height: var(--del-h);
  transition: transform var(--del-out-ms) var(--del-ease);
}
.del--open .del__trash {
  transform: translateX(var(--del-x));
  transition: transform var(--del-open-ms) var(--del-ease);
}
.del__glyph {
  display: grid;
  place-items: center;
  transition: transform var(--del-tap-ms) var(--del-ease);
}
.del__trash:active .del__glyph {
  transform: scale(0.94);
}
/* The open trash (Update Q17): the lid turns about the bar's left end and drops, the body squashes
   from its base, so the glyph stays centred in its box with a gap between them. */
.del__trash :deep(.icon) {
  overflow: visible;
}
.del__trash :deep(.icon__part--lid) {
  transform-box: view-box;
  transform-origin: var(--del-lid-origin);
  transition: transform var(--del-lid-ms) var(--del-ease-lid);
}
.del__trash :deep(.icon__part--body) {
  transform-box: view-box;
  transform-origin: var(--del-body-origin);
  transition: transform var(--del-wall-ms) var(--del-ease);
}
.del--open .del__trash :deep(.icon__part--lid) {
  transform: translateY(var(--del-lid-drop)) rotate(var(--del-lid-open));
}
.del--open .del__trash :deep(.icon__part--body) {
  transform: scaleY(var(--del-body-scale));
}
/* A cancel squashes the trash a moment (rare-ui's settle). */
.del--kept .del__glyph {
  animation: del-settle var(--del-settle-ms) var(--del-ease);
}
@keyframes del-settle {
  50% {
    transform: scale(0.86);
  }
}
.del__done {
  color: var(--color-danger);
}
.del-swap-enter-active,
.del-swap-leave-active {
  transition:
    opacity var(--del-swap-ms) var(--del-ease),
    transform var(--del-swap-ms) var(--del-ease);
}
.del-swap-enter-from,
.del-swap-leave-to {
  opacity: 0;
  transform: scale(0.6);
}
/* The strip (Q7): Base, revealed outward from the trash's edges and folded back to them, by a clip,
   not a width (CP-17). */
.del__strip {
  position: absolute;
  top: 0;
  left: var(--del-x);
  width: calc(var(--del-h) * 3 + var(--u-1));
  height: var(--del-h);
  display: flex;
  gap: var(--u-1);
  padding-left: var(--del-h);
  background: var(--color-bg);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  clip-path: inset(0 var(--del-clip-r) 0 var(--del-clip-l) round var(--radius-control));
  visibility: hidden;
  transition:
    clip-path var(--del-out-ms) var(--del-ease),
    visibility 0s linear var(--del-out-ms);
}
.del--placing .del__strip {
  transition: none;
}
.del--no-tick .del__strip {
  width: calc(var(--del-h) * 2);
}
.del--open .del__strip {
  visibility: visible;
  clip-path: inset(0 0 0 0 round var(--radius-control));
  transition:
    clip-path var(--del-open-ms) var(--del-ease),
    visibility 0s;
}
/* The cross and the tick fade and grow in after the strip starts, one after the other. */
.del__btn {
  flex: none;
  width: var(--del-h);
  height: var(--del-h);
  border: 0;
  padding: 0;
  background: none;
  cursor: pointer;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  opacity: 0;
  transform: translateX(var(--del-from)) scale(0.9);
  transition:
    opacity var(--del-out-ms) var(--del-ease),
    transform var(--del-out-ms) var(--del-ease);
}
.del--open .del__btn {
  opacity: 1;
  transform: none;
  transition:
    opacity var(--del-in-ms) var(--del-ease) var(--del-in-delay),
    transform var(--del-in-ms) var(--del-ease) var(--del-in-delay);
}
.del--open .del__tick {
  transition-delay: calc(var(--del-in-delay) + var(--del-stagger));
}
.del__btn:focus-visible {
  outline-offset: -2px;
}
.del__face {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  transition: transform var(--del-press-ms) var(--del-press-ease);
}
.del__btn:active .del__face {
  transform: scale(0.84);
}
.del__cross .del__face {
  color: var(--color-text);
}
.del__cross:hover .del__face {
  background: var(--color-border);
}
.del__tick .del__face {
  background: var(--color-danger);
  color: var(--color-on-red);
}
.del__tick:hover .del__face {
  opacity: 0.85;
}
/* The bubble (Q9): the floating surface, kept inside the container, its tail at the tick. */
.del__bubble {
  position: absolute;
  top: calc(100% + var(--u-1));
  left: var(--del-bubble-x);
  width: max-content;
  max-width: calc(var(--u-4) * 9);
  padding: var(--u-1) var(--u-2);
  font-size: var(--size-body);
  line-height: var(--lh-prose);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  opacity: 0;
  visibility: hidden;
  transition:
    opacity var(--del-out-ms) var(--del-ease),
    visibility 0s linear var(--del-out-ms);
}
.del--above .del__bubble {
  top: auto;
  bottom: calc(100% + var(--u-1));
}
.del--open .del__bubble {
  opacity: 1;
  visibility: visible;
  transition:
    opacity var(--del-in-ms) var(--del-ease) var(--del-in-delay),
    visibility 0s;
}
.del__tail {
  position: absolute;
  top: calc(var(--u-1) / -2);
  left: var(--del-tail-x);
  width: var(--u-1);
  height: var(--u-1);
  background: var(--color-surface);
  border-top: 1px solid var(--color-border);
  border-left: 1px solid var(--color-border);
  transform: rotate(45deg);
}
.del--above .del__tail {
  top: auto;
  bottom: calc(var(--u-1) / -2);
  transform: rotate(225deg);
}
/* On the canvas (V3.4 T70 Q7): closed, the trash as its station menu's neighbours (T64 A · Bare), no
   fill, in the activity's colour, hover Base, press Line, Grey when greyed; open, the strip as above. */
.del--bare .del__trash {
  background: transparent;
  color: inherit;
}
.del--bare .del__trash:hover {
  background: var(--color-bg);
}
.del--bare .del__trash:active {
  background: var(--color-border);
}
.del--bare .del__trash:disabled {
  color: var(--color-text-muted);
  background: transparent;
  cursor: default;
}
/* On an activity's colour (T59 Q8): closed, the trash fills with the band's text colour at 16%
   (28% on hover) and takes that colour; the strip, its buttons and the bubble keep the app's own look. */
/* Closed and open looks crossfade (T59 S6.4): the grey fill and the band's glyph fade out as the
   app's Ink glyph, like the cross beside it on the strip's Base, fades in, and back on a fold; on
   the trash's own timing, from the click. The two glyphs stack and move as one. */
.del--on-colour .del__trash,
.del--on-colour .del__trash:hover {
  display: grid;
  place-items: center;
  background: transparent;
  color: var(--color-text);
}
.del--on-colour .del__trash::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--on-fill);
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
}
.del--on-colour .del__trash:hover::before {
  background: var(--on-fill-hover);
}
.del--on-colour .del__glyph {
  position: relative;
  grid-area: 1 / 1;
}
.del--on-colour .del__glyph--on {
  color: var(--on);
}
.del--on-colour .del__trash::before,
.del--on-colour .del__glyph--on,
.del--on-colour .del__glyph--under {
  transition:
    transform var(--del-tap-ms) var(--del-ease),
    opacity var(--del-out-ms) var(--del-ease);
}
.del--on-colour .del__glyph--under,
.del--on-colour.del--open .del__trash::before,
.del--on-colour.del--open .del__glyph--on {
  opacity: 0;
}
.del--on-colour.del--open .del__glyph--under {
  opacity: 1;
}
.del--on-colour.del--open .del__trash::before,
.del--on-colour.del--open .del__glyph--on,
.del--on-colour.del--open .del__glyph--under {
  transition:
    transform var(--del-tap-ms) var(--del-ease),
    opacity var(--del-open-ms) var(--del-ease);
}
/* On a colour, the strip's Base also fades as it opens and folds (T59 S6.5): over the trash it
   turns softly to the trash's grey, with the trash's crossfade, and is gone before it hides. */
.del--on-colour .del__strip {
  opacity: 0;
  transition:
    clip-path var(--del-out-ms) var(--del-ease),
    opacity var(--del-out-ms) var(--del-ease),
    visibility 0s linear var(--del-out-ms);
}
.del--on-colour.del--open .del__strip {
  opacity: 1;
  transition:
    clip-path var(--del-open-ms) var(--del-ease),
    opacity var(--del-open-ms) var(--del-ease),
    visibility 0s;
}
.del--on-colour.del--placing .del__strip {
  transition: none;
}
.del--on-colour .del__btn:focus-visible {
  outline-color: var(--color-mark);
}
</style>
