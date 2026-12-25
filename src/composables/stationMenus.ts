// The station menus' state and actions (V3.4 T65 Q28, contract CP-29): one per canvas shell. Each
// frame the shell hands in where the selected row's stations are shown; `StationMenus.vue` draws the
// buttons from `view`. ▲ / ▼, the keys, Now and Spread become one held move through the canvas's own
// store write (T68's position session); play and pause go to the canvas. On a junction station the
// toggle switches junction mode; with it on, ▲ / ▼, the keys and Now move the whole junction (Q35).
import { shallowRef } from "vue";
import {
  bothMenusFit,
  menuColumns,
  menuHeight,
  moveStation,
  nudgeMinutes,
  spreadDot,
  type MenuAction,
  type MenuFacts,
} from "../lib/timeline/stationMenu";
import type { JunctionFacts } from "../lib/timeline/junctionMode";
import { isStraight, type StationKey, type StationSpan } from "../lib/timeline/stationMoves";
import { holdLimit, type RowFacts } from "../lib/timeline/stationTraits";

/** One station's menus as drawn: where its ring is (view px), its two columns, the greyed and pressed buttons. */
export interface StationMenuView {
  station: StationKey;
  x: number;
  y: number;
  left: MenuAction[];
  right: MenuAction[];
  greyed: MenuAction[];
  pressed: MenuAction[];
}

/** The selected row's menus this frame. */
export interface MenusView {
  id: number;
  menus: StationMenuView[];
  /** The row's selected station, End when none of its own is (V3.4 T70 Q9). */
  selected: StationKey;
}

/** Where the selected row's two stations are shown this frame (view px); null hides the menus. */
export type MenuAnchors = { id: number; start: { x: number; y: number }; end: { x: number; y: number } } | null;

export interface StationMenusHost {
  /** The selected station (T65 Q2). */
  selected(): { id: number; station: StationKey } | null;
  /** Makes a station the selected one (Q47, Tab). */
  pick(id: number, station: StationKey): void;
  /** A row's position now, columns resolved, with what the canvas knows of the row (V3.4 T74). */
  span(id: number): (StationSpan & RowFacts) | null;
  /** The canvas's clock range, absolute minutes. */
  range(): { min: number; max: number };
  /** Home's now (absolute minutes); absent in the sandbox, which has no Now and no Doing (Q10). */
  nowAbs?: () => number;
  canPlay?: (id: number) => boolean;
  focusAction?: (id: number) => "focus" | "release" | undefined;
  onFocus?: (id: number) => void;
  onDoing?: (id: number, action: "play" | "pause") => void;
  /** One held move of a row (T68). */
  persist(id: number, before: StationSpan, after: StationSpan): void;
  /** A station's junction-mode facts, or null when it is in no junction (Q36). */
  junction?: (id: number, station: StationKey) => JunctionFacts | null;
  /** The toggle or a double click (Q27a, Q65). */
  toggleJunction?: (id: number, station: StationKey) => void;
  /** With the mode on: the junction's point moves by `delta` minutes, as one held step (Q35, CP-31). */
  moveJunction?: (delta: number) => void;
  /** Straighten (T66 Q18): the row's Line into one column, one held move. */
  straighten?: (id: number, before: StationSpan) => void;
  /** Auto turn (T67 Q6, Q21): the row's Line placed by the Curve button's style, one held move. */
  autoTurn?: (id: number, before: StationSpan & RowFacts) => void;
}

const atStation = (span: StationSpan, station: StationKey) => (station === "end" ? span.endAbs : span.startAbs);

export function createStationMenus(host: StationMenusHost) {
  const view = shallowRef<MenusView | null>(null);
  let viewKey = "";

  function facts(id: number, station: StationKey, span: StationSpan & RowFacts): MenuFacts {
    return {
      station,
      inPlan: span.inPlan,
      running: span.running,
      turned: !isStraight(span),
      clock: host.nowAbs != null,
      canPlay: host.canPlay?.(id) ?? false,
      focus: host.focusAction?.(id),
      junction: host.junction?.(id, station) ?? null,
    };
  }

  /** A selected station's columns, or null when nothing is selected. */
  function columnsOfSelected() {
    const sel = host.selected();
    const span = sel ? host.span(sel.id) : null;
    return sel && span ? { sel, span, cols: menuColumns(facts(sel.id, sel.station, span)) } : null;
  }

  /** Lays the menus out on this frame's anchors: Auto (T64 R2d), and off-screen stations hide theirs. */
  function update(anchors: MenuAnchors, viewHeight: number) {
    const span = anchors ? host.span(anchors.id) : null;
    let next: MenusView | null = null;
    if (anchors && span) {
      const sel = host.selected();
      const selected = sel?.id === anchors.id ? sel.station : "end";
      const stations: StationKey[] = span.endAbs - span.startAbs < 0.01 ? ["dot"] : ["start", "end"];
      let menus = stations.map((station) => {
        const at = station === "end" ? anchors.end : anchors.start;
        // Both columns stay while a join picker is open, its ghosts under them (V3.4 T70 Q18; was T65 Q23).
        const cols = menuColumns(facts(anchors.id, station, span));
        return { station, x: Math.round(at.x * 10) / 10, y: Math.round(at.y * 10) / 10, ...cols };
      });
      if (menus.length === 2 && !bothMenusFit({ y: menus[0].y, h: menuHeight(menus[0]) }, { y: menus[1].y, h: menuHeight(menus[1]) })) {
        menus = menus.filter((m) => m.station === selected);
      }
      next = { id: anchors.id, menus: menus.filter((m) => m.y >= 0 && m.y <= viewHeight), selected };
    }
    const key = JSON.stringify(next);
    if (key === viewKey) return;
    viewKey = key;
    view.value = next;
  }

  /** A station's move: ▲ / ▼ by `minutes`, or to `abs` (Now). */
  function moveTo(id: number, station: StationKey, span: StationSpan & RowFacts, abs: number) {
    const { min, max } = host.range();
    const now = host.nowAbs?.();
    const minute = now == null ? undefined : Math.floor(now);
    // Never cross a held end: a minute short of it (Q13; V3.4 T74 Q19).
    const latestStart = station === "start" ? (holdLimit(span, "start", span.endAbs, minute, 1) ?? undefined) : undefined;
    const after = moveStation(span, station, abs, { min, max, latestStart });
    host.persist(id, span, after);
  }

  /** With the mode on, ▲ / ▼ and Now move the junction (Q35); true when they did. */
  function actOnJunction(id: number, station: StationKey, span: StationSpan, action: MenuAction, shift: boolean): boolean {
    if (!host.junction?.(id, station)?.on) return false;
    if (action === "up" || action === "down") host.moveJunction?.(nudgeMinutes(action, shift));
    else if (action === "now") {
      const now = host.nowAbs?.();
      if (now != null) host.moveJunction?.(Math.floor(now) - atStation(span, station));
    } else return false;
    return true;
  }

  /** A menu button on a station of the selected row (Q47: the station becomes the selected one first); a greyed one does nothing. */
  function act(id: number, station: StationKey, action: MenuAction, shift = false) {
    const span = host.span(id);
    if (!span || menuColumns(facts(id, station, span)).greyed.includes(action)) return;
    host.pick(id, station);
    if (["focus", "release"].includes(action)) {
      host.onFocus?.(id);
      return;
    }
    if (action === "junction") {
      host.toggleJunction?.(id, station);
      return;
    }
    if (!actOnJunction(id, station, span, action, shift)) actOnRow(id, station, span, action, shift);
  }

  function actOnRow(id: number, station: StationKey, span: StationSpan & RowFacts, action: MenuAction, shift: boolean) {
    if (action === "up" || action === "down") {
      moveTo(id, station, span, atStation(span, station) + nudgeMinutes(action, shift));
    } else if (action === "now") {
      const now = host.nowAbs?.();
      if (now != null) moveTo(id, station, span, Math.floor(now));
    } else if (action === "spread-up" || action === "spread-down") {
      const dir = action === "spread-up" ? "up" : "down";
      host.persist(id, span, spreadDot(span, dir, host.range()));
      host.pick(id, dir === "up" ? "start" : "end"); // the new station, to go on adjusting it
    } else if (action === "straighten") {
      host.straighten?.(id, span);
    } else if (action === "autoTurn") {
      host.autoTurn?.(id, span);
    } else if (action === "play" || action === "pause") {
      host.onDoing?.(id, action);
    }
  }

  /** ↑ / ↓ (Shift 5 min) and Tab on the selected station (Q21, Q46, Q53); true when the key was used. */
  function onKey(e: KeyboardEvent): boolean {
    if (e.altKey || e.ctrlKey || e.metaKey) return false;
    const s = columnsOfSelected();
    if (!s) return false;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const action = e.key === "ArrowUp" ? "up" : "down";
      if (s.cols.left.includes(action) && !s.cols.greyed.includes(action)) act(s.sel.id, s.sel.station, action, e.shiftKey);
      return true;
    }
    if (e.key === "Tab" && s.sel.station !== "dot") {
      e.preventDefault();
      host.pick(s.sel.id, s.sel.station === "start" ? "end" : "start");
      return true;
    }
    return false;
  }

  return { view, update, act, onKey };
}
