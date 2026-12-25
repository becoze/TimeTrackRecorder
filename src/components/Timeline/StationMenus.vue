<script setup lang="ts">
// The station menus (V3.4 T65 Q28, contract CP-29; T64's pick): one vertical column of 24px glyph
// buttons each side of a selected row's station, centred on it, in the activity's colour with no
// container (A · Bare). Left acts on the station, right on the Line. The shell lays them out each frame
// (`MenusView`); a clicked column stays still until the pointer leaves it, then glides back on the
// time-change spring. Buttons are named, with tooltips, and out of the Tab order (T64 Q19). A greyed
// button is disabled in Grey; the junction-mode toggle, on, is Red and pressed (Q36, style.md §5).
// Delete, last on the right (V3.4 T70 Q2, Q6, Q7), is the app's one delete button in its canvas look:
// the canvas trash, opening to the right; a plan member's asks which (Q3). With both stations' menus
// showing, one set has focus (Q8–Q12): the one with its delete open, else the hovered one (its hover box:
// the canvas's pointer, or a column's own), else the selected one; the other shrinks to 2/3 toward its
// station and greys, on the time-change spring.
import { computed, reactive, ref } from "vue";
import DeleteButton from "../ui/DeleteButton.vue";
import Icon from "../ui/Icon.vue";
import PlanDeleteChoices from "../ui/PlanDeleteChoices.vue";
import type { DeleteChoice } from "../../composables/deleteActivity";
import type { IconName } from "../ui/iconSet";
import type { MenusView } from "../../composables/stationMenus";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { CHANGE_SPRING } from "../../lib/motion/aoMotion";
import { springEasing } from "../../lib/motion/springEasing";
import {
  focusedStation,
  inHoverBox,
  MENU_BUTTON_PX,
  MENU_OFFSET_PX,
  MENU_UNFOCUSED_SCALE,
  type MenuAction,
} from "../../lib/timeline/stationMenu";
import type { StationKey } from "../../lib/timeline/stationMoves";

const props = defineProps<{
  view: MenusView | null;
  /** The selected activity's colour and topic. */
  colour: string;
  topic: string;
  /** Names the delete ("Delete activity", "Delete member"). */
  deleteLabel: string;
  /** The row is a plan member: its delete asks only this one or the whole plan (T70 Q3). */
  inPlan: boolean;
  /** The pointer over the canvas (view px), or null (T70 Q10). */
  pointer: { x: number; y: number } | null;
}>();

const emit = defineEmits<{
  act: [station: StationKey, action: MenuAction, shift: boolean];
  delete: [choice: DeleteChoice];
  /** Its delete opened: the station becomes the selected one (T70 Q9). */
  pick: [station: StationKey];
}>();

const { effectiveReduce } = useReduceMotion();
const glide = springEasing(CHANGE_SPRING);

/** A column held where it was clicked (its key → its Y), and the columns gliding back. */
const held = reactive(new Map<string, number>());
const gliding = reactive(new Set<string>());

const NAME: Record<StationKey, string> = { start: "Start", end: "End", dot: "Dot" };

function label(action: MenuAction, station: StationKey): string {
  const name = NAME[station];
  switch (action) {
    case "up":
      return `${name} 1 min earlier (↑)`;
    case "down":
      return `${name} 1 min later (↓)`;
    case "now":
      return `${name} to now`;
    case "focus":
      return props.inPlan ? "Focus this plan" : "Focus this activity";
    case "release":
      return "Return to automatic focus";
    case "play":
      return "Play";
    case "pause":
      return "Pause";
    case "spread-up":
      return "Spread up: a 10-minute Line ending here";
    case "junction":
      return "Junction mode: move the junction as a whole (double-click)";
    case "autoTurn":
      return "Auto turn: curve this Line by Curve's style";
    case "straighten":
      return "Straighten the Line";
    case "delete":
      return props.deleteLabel;
    default:
      return "Spread down: a 10-minute Line starting here";
  }
}

const GLYPH: Record<MenuAction, IconName<"canvas">> = {
  up: "up",
  down: "down",
  now: "now",
  focus: "focus",
  release: "focus",
  play: "play",
  pause: "pause",
  "spread-up": "spread-up",
  "spread-down": "spread-down",
  junction: "junction",
  straighten: "straighten",
  autoTurn: "auto-turn",
  delete: "trash",
};

/** The station whose column the pointer is over, and the one whose delete is open (T70 Q10, Q12). */
const columnHover = ref<StationKey | null>(null);
const deleting = ref<StationKey | null>(null);

/** The focused station while both stations' menus show; null with one (T70 Q9). */
const focus = computed<StationKey | null>(() => {
  const v = props.view;
  if (!v || v.menus.length < 2) return null;
  const p = props.pointer;
  const hovered = columnHover.value ?? (p ? (v.menus.find((m) => inHoverBox(m, p))?.station ?? null) : null);
  return focusedStation(v.selected, hovered, deleting.value);
});

interface Column {
  key: string;
  station: StationKey;
  side: "left" | "right";
  /** Not the focused station's (T70 Q8). */
  dim: boolean;
  actions: MenuAction[];
  greyed: MenuAction[];
  pressed: MenuAction[];
  x: number;
  y: number;
}

/** Each column's box: centred on its station (T64 R2e), 16px clear of the ring's centre. */
const columns = computed<Column[]>(() =>
  (props.view?.menus ?? []).flatMap((m) =>
    (["left", "right"] as const).flatMap((side) => {
      const actions = side === "left" ? m.left : m.right;
      if (actions.length === 0) return [];
      const key = `${props.view?.id}:${m.station}:${side}`;
      const x = side === "left" ? m.x - MENU_OFFSET_PX - MENU_BUTTON_PX : m.x + MENU_OFFSET_PX;
      const y = held.get(key) ?? m.y - (actions.length * MENU_BUTTON_PX) / 2;
      const dim = focus.value != null && focus.value !== m.station;
      return [{ key, station: m.station, side, dim, actions, greyed: m.greyed, pressed: m.pressed, x, y }];
    }),
  ),
);

function columnStyle(c: Column) {
  const style: Record<string, string> = { transform: `translate(${c.x}px, ${c.y}px)` };
  if (gliding.has(c.key) && !effectiveReduce.value) style.transition = `transform ${glide.ms}ms ${glide.easing}`;
  return style;
}

/** A column's set: full size in the activity's colour, or unfocused, 2/3 toward its station and half Grey (T70 Q8). */
function setStyle(c: Column) {
  const style: Record<string, string> = {
    transformOrigin: c.side === "left" ? "100% 50%" : "0% 50%",
    transform: c.dim ? `scale(${MENU_UNFOCUSED_SCALE})` : "none",
    color: c.dim ? `color-mix(in srgb, ${props.colour} 50%, var(--color-text-muted))` : props.colour,
  };
  if (!effectiveReduce.value) style.transition = `transform ${glide.ms}ms ${glide.easing}, color ${glide.ms}ms ${glide.easing}`;
  return style;
}

/** A delete opening or closing in a station's column holds its focus (T70 Q12). */
function onDeleteOpen(station: StationKey, open: boolean) {
  if (open) {
    deleting.value = station;
    emit("pick", station);
  } else if (deleting.value === station) deleting.value = null;
}

/** A click keeps its column still, so the next click lands on the same button (T64: the still menu). */
function hold(c: Column) {
  if (!held.has(c.key)) held.set(c.key, c.y);
}

function onClick(c: Column, action: MenuAction, e: MouseEvent) {
  hold(c);
  emit("act", c.station, action, e.shiftKey);
}

/** The tick, or a plan member's choice. */
function onDelete(choice?: string) {
  emit("delete", choice === "one" || choice === "all" ? choice : "plain");
}

/** The pointer left a column: it no longer hovers it; a held one glides back onto its station. */
function onLeave(c: Column) {
  if (columnHover.value === c.station) columnHover.value = null;
  if (!held.delete(c.key)) return;
  gliding.add(c.key);
  window.setTimeout(() => gliding.delete(c.key), glide.ms);
}

function onPress(e: PointerEvent) {
  e.preventDefault(); // the canvas keeps the focus, so the keys go on working (Q46)
}
</script>

<template>
  <div class="station-menus">
    <div
      v-for="c in columns"
      :key="c.key"
      class="station-menu"
      role="toolbar"
      aria-orientation="vertical"
      :aria-label="`${topic}, ${NAME[c.station]}: ${c.side === 'left' ? 'this station' : 'the Line'}`"
      :style="columnStyle(c)"
      @pointerenter="columnHover = c.station"
      @pointerleave="onLeave(c)"
    >
      <div class="station-menu__set" :class="{ 'station-menu__set--dim': c.dim }" :style="setStyle(c)">
        <template v-for="action in c.actions" :key="action">
          <div v-if="action === 'delete'" @click="hold(c)">
            <DeleteButton
              look="bare"
              set="canvas"
              align="start"
              within=".canvas-frame"
              :label="label(action, c.station)"
              :tick="!inPlan"
              :disabled="c.greyed.includes(action)"
              @confirm="onDelete"
              @open="(open: boolean) => onDeleteOpen(c.station, open)"
            >
              <template v-if="inPlan" #bubble="{ confirm }">
                <PlanDeleteChoices @choose="confirm" />
              </template>
            </DeleteButton>
          </div>
          <button
            v-else
            type="button"
            tabindex="-1"
            class="station-menu__btn"
            :class="{ 'station-menu__btn--on': c.pressed.includes(action) || action === 'release' }"
            :disabled="c.greyed.includes(action)"
            :aria-pressed="action === 'release' ? true : action === 'focus' ? false : action === 'junction' ? c.pressed.includes(action) : undefined"
            :aria-label="label(action, c.station)"
            :title="label(action, c.station)"
            @pointerdown="onPress"
            @click="onClick(c, action, $event)"
          >
            <Icon set="canvas" :name="GLYPH[action]" />
          </button>
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.station-menus {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.station-menu {
  position: absolute;
  left: 0;
  top: 0;
  width: 24px;
  pointer-events: auto;
  will-change: transform;
}

/* The column's buttons; unfocused, scaled toward the station by transform, its box kept (CP-17, T70 Q8). */
.station-menu__set {
  display: flex;
  flex-direction: column;
}

/* Lit when on and unfocused: the Red mixed half with Grey, as the set's colour (T70 Q8). */
.station-menu__set--dim .station-menu__btn--on {
  color: color-mix(in srgb, var(--color-mark) 50%, var(--color-text-muted));
}

/* A · Bare (T64 R2c): the glyph in the activity's colour, no container; hover Base, press Line (style.md §5). */
.station-menu__btn {
  display: grid;
  place-items: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: var(--radius-control);
  corner-shape: var(--corner-shape);
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.station-menu__btn:hover {
  background: var(--color-bg);
}

.station-menu__btn:active {
  background: var(--color-border);
}

/* Lit when on: an icon in an active state is Red (style.md §5). */
.station-menu__btn--on {
  color: var(--color-mark);
}

.station-menu__btn:disabled {
  color: var(--color-text-muted);
  background: transparent;
  cursor: default;
}
</style>
