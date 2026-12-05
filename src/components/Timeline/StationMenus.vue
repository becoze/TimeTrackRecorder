<script setup lang="ts">
// The station menus (V3.4 T65 Q28, contract CP-29; T64's pick): one vertical column of 24px glyph
// buttons each side of a selected row's station, centred on it, in the activity's colour with no
// container (A · Bare). Left acts on the station, right on the Line. The shell lays them out each frame
// (`MenusView`); a clicked column stays still until the pointer leaves it, then glides back on the
// time-change spring. Buttons are named, with tooltips, and out of the Tab order (T64 Q19). A greyed
// button is disabled in Grey; the junction-mode toggle, on, is Red and pressed (Q36, style.md §5).
import { computed, reactive } from "vue";
import Icon from "../ui/Icon.vue";
import type { IconName } from "../ui/iconSet";
import type { MenusView } from "../../composables/stationMenus";
import { useReduceMotion } from "../../composables/useReduceMotion";
import { CHANGE_SPRING } from "../../lib/motion/aoMotion";
import { springEasing } from "../../lib/motion/springEasing";
import { MENU_BUTTON_PX, MENU_OFFSET_PX, type MenuAction } from "../../lib/timeline/stationMenu";
import type { StationKey } from "../../lib/timeline/stationMoves";

const props = defineProps<{
  view: MenusView | null;
  /** The selected activity's colour and topic. */
  colour: string;
  topic: string;
}>();

const emit = defineEmits<{
  act: [station: StationKey, action: MenuAction, shift: boolean];
  grip: [event: PointerEvent, station: StationKey];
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
    case "play":
      return "Play";
    case "pause":
      return "Pause";
    case "grip":
      return "Move (drag)";
    case "spread-up":
      return "Spread up: a 10-minute Line ending here";
    case "junction":
      return "Junction mode: move the junction as a whole (double-click)";
    case "autoTurn":
      return "Auto turn: curve this Line by Curve's style";
    case "straighten":
      return "Straighten the Line";
    default:
      return "Spread down: a 10-minute Line starting here";
  }
}

const GLYPH: Record<MenuAction, IconName<"canvas">> = {
  up: "up",
  down: "down",
  now: "now",
  play: "play",
  pause: "pause",
  grip: "grip",
  "spread-up": "spread-up",
  "spread-down": "spread-down",
  junction: "junction",
  straighten: "straighten",
  autoTurn: "auto-turn",
};

interface Column {
  key: string;
  station: StationKey;
  side: "left" | "right";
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
      return [{ key, station: m.station, side, actions, greyed: m.greyed, pressed: m.pressed, x, y }];
    }),
  ),
);

function columnStyle(c: Column) {
  const style: Record<string, string> = { transform: `translate(${c.x}px, ${c.y}px)`, color: props.colour };
  if (gliding.has(c.key) && !effectiveReduce.value) style.transition = `transform ${glide.ms}ms ${glide.easing}`;
  return style;
}

/** A click keeps its column still, so the next click lands on the same button (T64: the still menu). */
function onClick(c: Column, action: MenuAction, e: MouseEvent) {
  if (action === "grip") return;
  if (!held.has(c.key)) held.set(c.key, c.y);
  emit("act", c.station, action, e.shiftKey);
}

/** The pointer left a held column: it glides back onto its station. */
function onLeave(c: Column) {
  if (!held.delete(c.key)) return;
  gliding.add(c.key);
  window.setTimeout(() => gliding.delete(c.key), glide.ms);
}

function onPress(c: Column, action: MenuAction, e: PointerEvent) {
  e.preventDefault(); // the canvas keeps the focus, so the keys go on working (Q46)
  if (action === "grip") emit("grip", e, c.station);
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
      @pointerleave="onLeave(c)"
    >
      <button
        v-for="action in c.actions"
        :key="action"
        type="button"
        tabindex="-1"
        class="station-menu__btn"
        :class="{
          'station-menu__btn--grip': action === 'grip',
          'station-menu__btn--on': c.pressed.includes(action),
        }"
        :disabled="c.greyed.includes(action)"
        :aria-pressed="action === 'junction' ? c.pressed.includes(action) : undefined"
        :aria-label="label(action, c.station)"
        :title="label(action, c.station)"
        @pointerdown="onPress(c, action, $event)"
        @click="onClick(c, action, $event)"
      >
        <Icon set="canvas" :name="GLYPH[action]" />
      </button>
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
  display: flex;
  flex-direction: column;
  width: 24px;
  pointer-events: auto;
  will-change: transform;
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

.station-menu__btn--grip {
  cursor: grab;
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
