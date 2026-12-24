// One canvas shell for Home and the group sandbox (V3.3 T41). Owns everything the two canvases
// used to clone: colours, axis load-in, stored columns, release settle, cursor, rAF loop, scroll and
// wheel, hit test, commit and the paint order. A canvas differs only by its options: its lane
// bands, grid style, clock, stores and the paint hooks for its own chrome.
import { computed, onUnmounted, ref, shallowRef, toRaw, watch, type Ref } from "vue";
import { useCanvasGestures, type GestureHost } from "./useCanvasGestures";
import { useLastStyle } from "./canvasStyles";
import { useCanvasMotion } from "./useCanvasMotion";
import { endSession } from "./positionSession";
import { overlayOwnsKeys } from "./keyGuard";
import { createStationMenus, type MenuAnchors } from "./stationMenus";
import { createGapGhosts, type GapSource } from "./gapGhosts";
import type { CreateMethod } from "./useCreateMethod";
import { buildLoadInRoster, createAxisLoadIn } from "../lib/timeline/canvasKit/axisLoadIn";
import type { BandSource, CanvasEntry, LaneBand } from "../lib/timeline/canvasKit/bands";
import { readCanvasColours, type CanvasColours } from "../lib/timeline/canvasKit/colours";
import { canvasPaper } from "../lib/timeline/canvasKit/font";
import { paintPreviewFrame, paintPreviewWatermark, previewLabelMinute } from "../lib/timeline/canvasKit/previewMarks";
import { hitTestSpans } from "../lib/timeline/canvasKit/hitTest";
import { columnAtSpineX } from "../lib/timeline/canvasKit/laneSnap";
import { GUIDE_FADE_S, paintColumnEdges, paintColumnNumbers, type GuideSpec } from "../lib/timeline/canvasKit/columnGuide";
import { labelSpineX, railOf, stationsOf } from "../lib/timeline/canvasKit/stations";
import { AXIS_WIDTH } from "../lib/timeline/canvasKit/metrics";
import {
  paintAxisBorder,
  paintBandBodies,
  paintDrawGhost,
  paintGrid,
  paintManipIndicator,
  paintPrecisionCue,
  type BodyHooks,
  type GridStyle,
  type PaintFrame,
} from "../lib/timeline/canvasKit/paintPasses";
import { paintPresence, type PresenceLook } from "../lib/timeline/canvasKit/presencePaint";
import type { PresenceChange } from "./rowPresence";
import { snapAbsMinutes } from "../lib/timeline/canvasKit/clock";
import { applySoftJoinSnap, softJoinContextFromManip, softJoinPartner } from "../lib/timeline/canvasKit/resolveManipCommit";
import type { Clock, HitResult, HitSpan, ManipState } from "../lib/timeline/canvasKit/types";
import { createScrollCoast, isWheelNotch, WHEEL_NOTCH_TRAVEL, wheelDeltaPixels } from "../lib/timeline/inertialCoast";
import { aimAt, landing, newLineLanding, packBand, partsOf, SLOTS, straightenSpan, type Occupant } from "../lib/timeline/lineColumns";
import type { SoftJoinContext } from "../lib/timeline/junctionLayout";
import type { AoCoords, MotionKind } from "../lib/motion/aoMotion";
import { clampGhostSpineX, laneSpineX, stationX } from "../lib/timeline/canvasKit/laneGeometry";
import { prefersReducedMotion } from "../lib/timeline/spring";
import { dayHeightPx, hourHeightPx, hourLabelStep, showHalfHourTicks, snapStepFor } from "../lib/timeline/timeMath";
import { registerCreateAbort } from "../lib/desktop/homeBack";
import { bendAbs, placeStation, stationOfZone, type DropCommit, type StationColumns, type StationKey, type StationSpan } from "../lib/timeline/stationMoves";
import type { RowFacts } from "../lib/timeline/stationTraits";
import { MENU_LABEL_SHIFT_PX, type MenuAction } from "../lib/timeline/stationMenu";
import { canPick, ghostPath, joinCandidates, type JoinCandidate, type JoinKind, type JoinRow } from "../lib/timeline/joinPicker";
import { gapGhosts, type GapRow, type GapGhost } from "../lib/timeline/gapGhosts";
import { GHOST_DIM, ghostAt, paintGhostLines, paintGhostRings, type GhostPaint } from "../lib/timeline/canvasKit/joinGhosts";
import { capsuleReach, RING_R, STACK_STEP } from "../lib/timeline/canvasKit/stationLooks";
import { bendCentreY, distanceToPath, linePath, type Pt } from "../lib/timeline/linePath";
import { formatAmount } from "../lib/history/stepName";
import type { StepHint } from "../lib/history/step";
import type { SortRow } from "../lib/timeline/sortColumns";
import { styleById, type StyleId } from "../lib/timeline/canvasStyles";
import {
  carryBy,
  clampCarry,
  clampShift,
  groupParts,
  hingeTo,
  junctionFacts,
  membersAt,
  pointOf,
  shiftPoint,
  type GroupMove,
  type JunctionMember,
  type JunctionPoint,
  type JunctionRow,
} from "../lib/timeline/junctionMode";

/** The camera a canvas scrolls and zooms with (Home: date axis; Group: relative days). */
export interface CanvasCamera {
  zoomPercent: Readonly<Ref<number>>;
  viewportHeight: Readonly<Ref<number>>;
  contentHeight: Readonly<Ref<number>>;
  scrollRequestId: Readonly<Ref<number>>;
  dayPickActive: Readonly<Ref<boolean>>;
  axisChromeVisible: Readonly<Ref<boolean>>;
  setViewportHeight: (h: number) => void;
  setScrollTop: (top: number) => void;
  syncFocusedFromScroll: () => void;
  nudgeZoom: (deltaSteps: number, anchorYInViewport?: number) => void;
  takePendingScroll: () => number | null;
  /** Home sends all wheel travel to the spring. The sandbox separates notches and touchpad coasting. */
  wheelTravel?: (event: WheelEvent) => number;
  scrollBy: (delta: number) => void;
  /** Stop the camera: its scroll spring, a zoom step at its target (V3.4 T77 Q6). */
  stopScrollAnim: () => void;
}

/** A row's stored span, for the start of a gesture. */
export interface StoredSpan {
  startAbs: number;
  endAbs: number;
  uuid: string;
  /** Home Doing: the open end survives a move; its end's time is now (V3.4 T74). */
  keepDoing: boolean;
  /** A plan member: its stations' times are the plan's (V3.4 T65 Q26, T74 Q21). */
  inPlan: boolean;
  /** Stored station columns (V3.4 T62); null = not placed yet. */
  startCol: number | null;
  endCol: number | null;
  /** Each station's slot in its column (V3.4 T69). */
  startSlot: number;
  endSlot: number;
  /** The bend, minutes after the start (null = the middle). */
  turnMin: number | null;
}

/** The selected station (V3.4 T65 Q2): a Line's start or end, or a Dot. */
export interface SelectedStation {
  id: number;
  station: StationKey;
}

/** Paint points a canvas may add to, on top of the body hooks. */
export interface ShellHooks<R> extends BodyHooks<R> {
  /** A matching activity under the pointer in a companion list or chart. */
  hoveredRow?: () => number | null;
  beginFrame?: (frame: PaintFrame) => void;
  afterBand?: (frame: PaintFrame, band: LaneBand<R>) => void;
  afterBodies?: (frame: PaintFrame) => void;
}

export type MenuHit = { id: number; zone: "menu" };

/** The create ghost's key in the motion core: no row has it (V3.4 T73 Q9). */
const GHOST_ID = -1;

/** A row's position alone, without what the canvas knows of the row (its facts). */
const spanOnly = ({ startAbs, endAbs, startCol, endCol, startSlot, endSlot, turnMin }: StationSpan): StationSpan => ({ startAbs, endAbs, startCol, endCol, startSlot, endSlot, turnMin });

/** A new Line's two points as they were put: the first (`startAbs`, `fromX`), then the second (`endAbs`, `toX`). */
export interface CreatePoints {
  startAbs: number;
  endAbs: number;
  fromX: number;
  toX: number;
}

export interface CanvasShellOptions<R> {
  scrollEl: Readonly<Ref<HTMLElement | null>>;
  canvasEl: Readonly<Ref<HTMLCanvasElement | null>>;
  camera: CanvasCamera;
  /** The canvas's clock; the shell adds `snap` at the zoom's unit (V3.4 T60). */
  clock: Omit<Clock, "snap">;
  /** Content Y for absolute minutes at the frame's day height. */
  contentYAtAbs: (abs: number, dayH: number) => number;
  bands: BandSource<R>;
  grid: GridStyle;
  /** Time stamp for absolute minutes (labels, indicators). */
  stamp: (abs: number) => string;
  createMethod: Ref<CreateMethod>;
  precisionBusy: Ref<boolean>;
  selectedId: () => number | null;
  storedSpan: (id: number) => StoredSpan | null;
  /**
   * Save a new row (`startAbs` ≤ `endAbs`) with each station's column and slot as put (`aim`); the
   * store lands each beside what runs there (V3.4 T69, T73).
   */
  persistCreate: (startAbs: number, endAbs: number, aim: StationColumns) => Promise<{ id: number }>;
  /**
   * A row's station columns and slots (a sideways drop, V3.4 T62, T69). This and `persistSettle`
   * hold the move in the row's position session, saved when the user stops moving it (V3.4 T68).
   */
  persistColumns: (id: number, columns: StationColumns) => Promise<void>;
  /** A drop's move / resize at release (the shell skips spans that did not change). */
  persistSettle: (settled: DropCommit) => Promise<void>;
  /**
   * Commit rule ahead of the soft-join snap (Home plans): a span to settle to, "skip" for no
   * settle, or null for the default soft join. `step`: the zoom's snap unit in minutes.
   */
  commitSnap?: (m: ManipState, step: number) => { startAbs: number; endAbs: number } | "skip" | null;
  onSelect: (id: number) => void;
  onEmptyDown: () => void;
  /** A new row was saved (the sandbox selects it). */
  onCreated?: (id: number) => void;
  /** Hit tested before the activities (Home's mini menu button). */
  hitFirst?: (contentX: number, contentY: number) => MenuHit | null;
  onSpecialHit?: GestureHost["onSpecialHit"];
  rejectCreateAt?: GestureHost["rejectCreateAt"];
  /** Keep painting every frame (Home: a Doing charge is live). */
  keepDrawing?: () => boolean;
  /** Home's now, absolute minutes: the station menus' Now (V3.4 T65 Q10; the sandbox has none). */
  nowAbs?: () => number;
  /** Doing may start on this row (`canStartDoing`): its menus show play (Home). */
  canPlay?: (id: number) => boolean;
  /** Play or pause from a station menu (Home, T65 Q16). */
  onDoing?: (id: number, action: "play" | "pause") => void;
  /** The ghosts over empty time (Home only, V3.4 T80). */
  gaps?: GapSource;
  /**
   * A junction moved as a whole (V3.4 T65 junction mode; CP-31): every member's new span, held as one
   * step in the session of `owner`, the selected station's row.
   */
  persistGroup?: (moves: { id: number; before: StationSpan; after: StationSpan }[], owner: SelectedStation, hint?: StepHint) => void;
  hooks?: ShellHooks<R>;
}

export function useCanvasShell<R>(opts: CanvasShellOptions<R>) {
  const { scrollEl, canvasEl, camera } = opts;
  const hooks: ShellHooks<R> = opts.hooks ?? {};
  const loadIn = createAxisLoadIn();
  let colours: CanvasColours | null = null;
  let rafId = 0;
  let needsDraw = true;
  let alive = true;
  let resizeObserver: ResizeObserver | null = null;

  function invalidate() {
    needsDraw = true;
  }

  /** The snap unit at the live zoom (T60): 1 minute where a minute can be aimed at, else 5. */
  function snapStep(): number {
    return snapStepFor(hourHeightPx(camera.zoomPercent.value, Math.max(1, camera.viewportHeight.value)));
  }

  const clock: Clock = { ...opts.clock, snap: (abs) => snapAbsMinutes(abs, snapStep()) };

  // ── Lanes ──────────────────────────────────────────────────────────────────

  /**
   * Columns a sideways drop has chosen but the store has not mirrored yet (one save away), so
   * the column spring heads for the new column from the first frame (V3.4 T62).
   */
  const pendingColumns = new Map<number, StationColumns>();

  // ── The selected station (V3.4 T65 Q2) ─────────────────────────────────────

  /** The station last pressed; it counts only while its activity is the selected one. */
  const picked = ref<SelectedStation | null>(null);

  function isDotNow(id: number): boolean {
    const s = opts.storedSpan(id);
    return !!s && Math.abs(s.endAbs - s.startAbs) < 0.01;
  }

  /** The selected activity's station: the one pressed, else its end (a Dot itself). */
  function selectedStation(): SelectedStation | null {
    const id = opts.selectedId();
    if (id == null) return null;
    if (isDotNow(id)) return { id, station: "dot" };
    const p = picked.value;
    // A station picked on this row (a Dot that has since spread counts as its end).
    if (p?.id === id && p.station !== "dot") return { id, station: p.station };
    return { id, station: "end" };
  }

  /** Makes a station the selected one (a menu click, Tab; T65 Q47, Q21). */
  function pickStation(id: number, station: StationKey) {
    picked.value = { id, station };
    endJunctionUnlessAt(id, station); // Tab or a menu click onto a station outside the junction (Q37)
    invalidate();
  }

  /**
   * A press on an activity picks its station, then selects it. With junction mode on, a press on any
   * member's station at the junction or on a member's body picks that member's junction station, so
   * the mode stays and a drag moves the whole junction (Q59; developer video 10); any other press ends it.
   */
  function onSelectHit(id: number, zone: string) {
    if (zone !== "menu") {
      const station = stationOfZone(zone, isDotNow(id));
      const member = liveJunction()?.members.find((m) => m.id === id);
      const keeps = member && (zone === "body" || station === member.station);
      picked.value = { id, station: keeps ? member.station : station };
      if (!keeps) junctionPoint.value = null;
    }
    opts.onSelect(id);
    invalidate();
  }

  // ── Junction mode (V3.4 T65 Q27a–Q64; CP-31) ───────────────────────────────

  /** The junction selected as a whole: its point, or null. A selection state, never saved (Q37). */
  const junctionPoint = ref<JunctionPoint | null>(null);

  /** The rows that may have a station at `abs`: its day's, and the day before's (a Line ending at midnight). */
  function junctionRows(abs: number): JunctionRow[] {
    const ids = new Set([...opts.bands.bandAtAbs(abs).entries, ...opts.bands.bandAtAbs(abs - 1).entries].map((en) => en.id));
    return [...ids].flatMap((id) => {
      const span = stationSpanOf(id);
      return span ? [{ id, span, running: span.running, inPlan: span.inPlan }] : [];
    });
  }

  /** A station's junction: its point and its members (two or more rows), or null. */
  function junctionOf(id: number, station: StationKey): { point: JunctionPoint; members: JunctionMember[] } | null {
    const span = stationSpanOf(id);
    if (!span) return null;
    const point = pointOf(span, station);
    const members = membersAt(junctionRows(point.abs), point);
    return members.length >= 2 && members.some((m) => m.id === id) ? { point, members } : null;
  }

  const samePoint = (a: JunctionPoint, b: JunctionPoint) => Math.abs(a.abs - b.abs) < 0.01 && a.col === b.col;

  /**
   * The junction in junction mode: its point and the stations there (two or more). The mode remembers
   * only its point, never asks where the selection is, so Home's selection catching up a moment after
   * a press can't end it (developer video 10); it ends explicitly (Q37: Esc, the toggle, a press or a
   * pick off the junction, the selection on a non-member).
   */
  function liveJunction(): { point: JunctionPoint; members: JunctionMember[] } | null {
    const p = junctionPoint.value;
    if (!p) return null;
    const members = membersAt(junctionRows(p.abs), p);
    return members.length >= 2 ? { point: p, members } : null;
  }

  /** Ends junction mode unless this station is at its point. */
  function endJunctionUnlessAt(id: number, station: StationKey) {
    const p = junctionPoint.value;
    const span = p ? stationSpanOf(id) : null;
    if (p && !(span && samePoint(pointOf(span, station), p))) junctionPoint.value = null;
  }

  /** The toggle or a double click (Q27a, Q65): on unless greyed (Q41, Q52); the open session saves first (Q60). */
  function toggleJunction(id: number, station: StationKey) {
    const j = junctionOf(id, station);
    if (!j) return;
    const on = liveJunction();
    if (!on && junctionFacts(j.members, false).locked) return;
    void endSession();
    junctionPoint.value = on && samePoint(on.point, j.point) ? null : j.point;
    invalidate();
  }

  /**
   * With the mode on, ▲ / ▼, the keys and Now: every member's station at the point moves by `delta`,
   * as far as the 5-minute rule and the clock allow (Q35, Q40, Q64), held as one step (CP-31).
   */
  function moveJunction(delta: number) {
    const j = liveJunction();
    const sel = selectedStation();
    if (!j || !sel) return;
    const now = opts.nowAbs?.();
    const allowed = clampShift(j.members, delta, { min: 0, max: opts.clock.maxAbs(), now: now == null ? undefined : Math.floor(now) });
    if (allowed === 0) return;
    opts.persistGroup?.(shiftPoint(j.members, allowed), sel);
    junctionPoint.value = { ...j.point, abs: j.point.abs + allowed };
    invalidate();
  }

  /** A double click on a junction station toggles the mode (Q65); elsewhere it is two clicks. */
  function onDoubleClick(e: MouseEvent) {
    const el = scrollEl.value;
    if (!el || manip.value || stylePreview.value) return; // a preview is view-only (T67 CHK-1)
    const rect = el.getBoundingClientRect();
    const hit = hitTest(e.clientX - rect.left, e.clientY - rect.top + el.scrollTop);
    if (!hit || hit.zone === "menu" || hit.zone === "body") return;
    const station = stationOfZone(hit.zone, isDotNow(hit.id));
    const j = junctionOf(hit.id, station);
    if (!j || (!liveJunction() && junctionFacts(j.members, false).locked)) return;
    picked.value = { id: hit.id, station };
    toggleJunction(hit.id, station);
  }

  // ── The join picker (V3.4 T65 Q14, Q31, Q94–Q106; CP-32) ────────────────────

  /** The open picker: the clicked station and its offers, nearest first. */
  const joinPicker = ref<{ id: number; station: StationKey; candidates: JoinCandidate[] } | null>(null);
  /** The ghost under the pointer, -1 for none (Q104). */
  const joinHover = ref(-1);
  /** The ghost pressed: its bubble, at the press (view px; Q23 of T64). */
  const joinChoice = ref<{ index: number; x: number; y: number } | null>(null);
  /** The ghosts last painted, for their fade after the picker closes (Q97). */
  let lastGhosts: GhostPaint[] = [];

  /** The rows within 6 hours of `abs`: its day's and the days either side. */
  function joinRowsNear(abs: number): JoinRow[] {
    const entries = new Map<number, CanvasEntry<R>>();
    for (const at of [abs - 360, abs, abs + 360]) for (const en of opts.bands.bandAtAbs(at).entries) entries.set(en.id, en);
    return [...entries.values()].flatMap((en) => {
      const span = stationSpanOf(en.id);
      return span ? [{ id: en.id, span, topic: en.topic || "untitled", running: span.running, inPlan: span.inPlan }] : [];
    });
  }

  /** A click on a station opens its picker when it may join and has offers (Q31, Q94, Q98). */
  function openJoinPicker(id: number, station: StationKey) {
    const span = stationSpanOf(id);
    if (!span) return;
    const rows = joinRowsNear(station === "end" ? span.endAbs : span.startAbs);
    const row = rows.find((r) => r.id === id);
    if (!row || !canPick(row, station, junctionOf(id, station) != null)) return;
    const candidates = joinCandidates(row, station, rows, (at) => occupantsOf(opts.bands.bandAtAbs(at), id));
    joinPicker.value = candidates.length > 0 ? { id, station, candidates } : null;
    joinHover.value = -1;
    joinChoice.value = null;
    invalidate();
  }

  function closeJoinPicker() {
    if (!joinPicker.value) return;
    joinPicker.value = null;
    joinHover.value = -1;
    joinChoice.value = null;
    invalidate();
  }

  /** Each offer's ghost, content px: from the clicked station as shown to where it would land (Q101). */
  function ghostPaths(dayH: number): { pts: Pt[]; kind: JoinKind }[] {
    const p = joinPicker.value;
    const span = p ? stationSpanOf(p.id) : null;
    if (!p || !span) return [];
    const shown = displayedX(p.id);
    const end = p.station === "end";
    const x = end ? (shown?.endX ?? stationX(span.endCol, span.endSlot)) : (shown?.startX ?? stationX(span.startCol, span.startSlot));
    const from = { x, y: opts.contentYAtAbs(end ? span.endAbs : span.startAbs, dayH) };
    return p.candidates.map((c) => ({ kind: c.kind, pts: ghostPath(from, { x: stationX(c.col, c.slot), y: opts.contentYAtAbs(c.abs, dayH) }) }));
  }

  /**
   * The ghost under a pointer event, -1 for none: drawn out, and never on the clicked station's ring,
   * so a press there drags the station (as in the T64 playground).
   */
  function ghostIndexAt(e: PointerEvent): number {
    const g = ghostsAt(e);
    if (!g || g.onStation) return -1;
    const i = ghostAt(g.paths, g.at, distanceToPath);
    return i >= 0 && (lastGhosts[i]?.draw ?? 1) >= 0.95 ? i : -1;
  }

  /** The open picker's ghosts (content px), the pointer, and whether it is on the clicked station's ring. */
  function ghostsAt(e: PointerEvent): { paths: { pts: Pt[]; kind: JoinKind }[]; at: Pt; onStation: boolean } | null {
    const el = scrollEl.value;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const dayH = dayHeightPx(camera.zoomPercent.value, Math.max(1, camera.viewportHeight.value));
    const paths = ghostPaths(dayH);
    const at = { x: e.clientX - rect.left, y: e.clientY - rect.top + el.scrollTop };
    const from = paths[0]?.pts[0];
    if (!from) return null;
    return { paths, at, onStation: Math.hypot(at.x - from.x, at.y - from.y) <= RING_R + 4 };
  }

  /**
   * A junction offer across slots (V3.4 T76 Q11 a): the junction as it will be after the join, view px:
   * each slot's dots in its members' colours (the joined station's Paper, its Grey dot drawn apart);
   * none for a station or one slot (its ring).
   */
  function junctionPreview(c: JoinCandidate, end: Pt, frame: PaintFrame): GhostPaint["junction"] {
    const stacks = c.junction?.stacks;
    if (!stacks || stacks.length < 2) return undefined;
    const entries = opts.bands.bandAtAbs(c.abs).entries;
    const colourOf = (id: number | null) => (id == null ? canvasPaper() : entries.find((en) => en.id === id)?.colour || frame.c.accent);
    const x = (slot: number) => stationX(c.col, slot);
    const mine = stacks.find((st) => st.ids.includes(null))!;
    const dot = { x: x(mine.slot), y: end.y + (mine.ids.indexOf(null) - (mine.ids.length - 1) / 2) * STACK_STEP };
    const slots = stacks.map((st) => ({ x: x(st.slot), colours: st.ids.map(colourOf) }));
    return { x0: slots[0].x, x1: slots[slots.length - 1].x, h: capsuleReach(c.junction!.most), slots, dot };
  }

  /** This frame's ghosts (view px): drawn out one after another, nearest first; a hovered one's stroke growing, the others dimmed (Q97, Q104). */
  function frameGhosts(frame: PaintFrame): number {
    const p = joinPicker.value;
    const fade = motion.ghostFadeFor(p != null);
    if (p) {
      const lit = joinChoice.value?.index ?? joinHover.value;
      lastGhosts = ghostPaths(frame.dayH).map((g, i) => {
        const key = `${p.id}:${p.station}:${i}`;
        const draw = motion.ghostDrawFor(key, i * 60);
        const settled = draw >= 1 ? 1 : 0;
        const pts = g.pts.map((q) => ({ x: q.x, y: q.y - frame.top }));
        return {
          kind: g.kind,
          pts,
          junction: junctionPreview(p.candidates[i], pts[pts.length - 1], frame),
          draw,
          settle: g.kind === "same" ? motion.ghostToward(`${key}:settle`, settled, 0) : 0,
          hover: motion.ghostToward(`${key}:hover`, i === lit ? 1 : 0, 0),
          dim: motion.ghostToward(`${key}:dim`, lit >= 0 && i !== lit ? GHOST_DIM : 1, 1),
        };
      });
    }
    if (fade <= 0) lastGhosts = [];
    return fade;
  }

  let ghostFade = 0;

  // ── Rows entering and leaving (V3.4 T70 Q14) ────────────────────────────────
  /** Every row's look in the last frame painted, and the one being painted. */
  let lastLooks = new Map<number, PresenceLook[]>();
  let frameLooks = new Map<number, PresenceLook[]>();
  /** Rows gone from the store, drawn back from their last look until their spring is home. */
  const leaving = new Map<number, PresenceLook[]>();

  function keepLook(look: PresenceLook) {
    const list = frameLooks.get(look.id);
    if (list) list.push(look);
    else frameLooks.set(look.id, [look]);
  }

  /**
   * A store's write made rows enter or leave this canvas: an entering row draws out where it lands; a
   * leaving one draws back from where it was last painted (one not on screen just goes).
   */
  function rowsPresence(change: PresenceChange) {
    for (const id of change.left) {
      const looks = lastLooks.get(id);
      if (!looks) continue;
      leaving.set(id, looks);
      motion.presenceTo(id, 0);
    }
    for (const id of change.entered) {
      leaving.delete(id);
      motion.presenceTo(id, 1);
    }
    invalidate();
  }

  /** The leaving rows, over every band, shifted by the scroll since they were last painted. */
  function paintLeaving(frame: PaintFrame) {
    for (const [id, looks] of leaving) {
      const at = motion.presenceOf(id);
      if (at == null) {
        leaving.delete(id);
        continue;
      }
      for (const look of looks) paintPresence(frame.ctx, look, at, look.top - frame.top);
    }
  }

  /** The bubble of the pressed ghost: where it was pressed and how far the clicked station moves (Q105; "Confirm join", V3.4 T76 Q7). */
  const joinBubble = computed(() => {
    const c = joinChoice.value;
    const cand = c ? joinPicker.value?.candidates[c.index] : undefined;
    if (!c || !cand) return null;
    return { x: c.x, y: c.y, amount: formatAmount(cand.amount) };
  });

  /** The tick: the clicked station onto the partner, one held join (Q32, Q95, Q102). */
  function joinTick() {
    const p = joinPicker.value;
    const c = joinChoice.value;
    const cand = p && c ? p.candidates[c.index] : undefined;
    const span = p ? stationSpanOf(p.id) : null;
    closeJoinPicker();
    if (!p || !cand || !span) return;
    persistMove(p.id, span, cand.after, { joinedTo: cand.id });
  }

  // ── Sort and Curve (V3.4 T66, T67; CP-35, CP-36) ───────────────────────────

  const DAY_MIN = 1440;
  /** The Curve button's style: Auto turn's (T67 Q21). */
  const { lastStyle: lastCurve } = useLastStyle("curve");

  /** In view now, absolute minutes: "On screen" (design record Q34a). */
  function visibleRange(): { from: number; to: number } | null {
    const el = scrollEl.value;
    return el ? { from: opts.clock.absAtY(el.scrollTop), to: opts.clock.absAtY(el.scrollTop + el.clientHeight) } : null;
  }

  /** A Line crossing midnight: pinned (T66 Q3). */
  const overnight = (s: StationSpan) => s.endAbs > opts.bands.bandAtAbs(s.startAbs).dayStartAbs + DAY_MIN + 0.01;

  /** The rows on a scope's days and on those up to `days` either side. */
  function idsAround(range: { from: number; to: number }, days: number): number[] {
    const ids = new Set<number>();
    for (let at = range.from - days * DAY_MIN; at <= range.to + days * DAY_MIN; at += DAY_MIN) for (const en of opts.bands.bandAtAbs(at).entries) ids.add(en.id);
    return [...ids];
  }

  /** The rows around a scope: in it and not overnight, movable; the rest pinned, for others to pack around. */
  function sortRows(range: { from: number; to: number }): SortRow[] {
    return idsAround(range, 1).flatMap((id) => {
      const s = stationSpanOf(id);
      if (!s) return [];
      const inScope = s.startAbs <= range.to && s.endAbs >= range.from && !overnight(s);
      return [{ id, span: spanOnly(s), pinned: !inScope }];
    });
  }

  /**
   * A style on screen (T66, T67 Q17): the moves held as one step, "Sort - Straight pack (12)" (Q22); an
   * open position session saves first, as its own step (T66 Q23). Returns how many activities moved;
   * none, no step.
   */
  function runStyle(id: StyleId): number {
    setPreview(null); // a run never starts from a preview (T67 Q31)
    const range = visibleRange();
    if (!range || !opts.persistGroup) return 0;
    const moves = styleById(id).run(sortRows(range));
    if (moves.length === 0) return 0;
    void endSession();
    opts.persistGroup(moves, { id: moves[0].id, station: "start" }, { verb: "style", id, count: moves.length });
    void endSession();
    invalidate();
    return moves.length;
  }

  // ── Junction drags (V3.4 T65 Q38, Q39, Q62, Q85–Q89; CP-31) ────────────────

  /** A drag in junction mode: a press on the ring is a hinge, on a member's body a carry. */
  interface GroupDrag {
    kind: "hinge" | "carry";
    point: JunctionPoint;
    members: JunctionMember[];
    dragged: JunctionMember;
  }

  /** Worked out once per drag, from the junction as it was at the press. */
  let groupCache: { m: ManipState; group: GroupDrag | null } | null = null;

  function groupOf(m: ManipState | null): GroupDrag | null {
    if (!m) return null;
    const raw = toRaw(m);
    if (groupCache?.m === raw) return groupCache.group;
    groupCache = { m: raw, group: null }; // reading the rows asks again: no group while it is worked out
    const j = liveJunction();
    const dragged = j?.members.find((x) => x.id === m.id);
    let group: GroupDrag | null = null;
    if (j && dragged) {
      const station = { "resize-start": "start", "resize-end": "end", dot: "dot", move: null }[m.mode];
      if (m.mode === "move") group = { kind: "carry", ...j, dragged };
      else if (station === dragged.station) group = { kind: "hinge", ...j, dragged };
    }
    groupCache = { m: raw, group };
    return group;
  }

  const inGroupDrag = (id: number) => !!groupOf(manip.value)?.members.some((x) => x.id === id);

  /**
   * The time the group moves by, as far as the limits allow (Q40, Q64): following the pointer while
   * held, snapped to the zoom's unit at the drop (`snap`), as any drop is.
   */
  function groupShift(m: ManipState, g: GroupDrag, snap = false): number {
    const now = opts.nowAbs?.();
    const limits = { min: 0, max: opts.clock.maxAbs(), now: now == null ? undefined : Math.floor(now) };
    const at = (abs: number) => (snap ? clock.snap(abs) : abs);
    if (g.kind === "carry") return clampCarry(g.members, at(m.previewStartAbs) - m.originStartAbs, limits);
    return clampShift(g.members, at(m.mode === "resize-end" ? m.previewEndAbs : m.previewStartAbs) - g.point.abs, limits);
  }

  const slotOf = (mb: JunctionMember) => (mb.station === "end" ? mb.span.endSlot : mb.span.startSlot);

  /**
   * A member while its group is held (follow): its span moved by the group's shift; its stations on the
   * pointer once the drag has left its press, keeping their places beside the dragged one. Its column
   * is decided at the drop (Q45).
   */
  function groupHeld(id: number): { startAbs: number; endAbs: number; startX: number; endX: number; bendMin: number } | null {
    const m = manip.value;
    const g = groupOf(m);
    const mb = g?.members.find((x) => x.id === id);
    if (!m || !g || !mb) return null;
    const delta = groupShift(m, g);
    const after = (g.kind === "carry" ? carryBy([mb], delta, 0) : hingeTo([mb], delta, g.point.col))[0].after;
    const s = mb.span;
    let startX = stationX(s.startCol, s.startSlot);
    let endX = stationX(s.endCol, s.endSlot);
    if (m.laneMoved && m.previewSpineX != null) {
      const from = g.kind === "carry" ? stationX(g.dragged.span.startCol, g.dragged.span.startSlot) : stationX(g.point.col, slotOf(g.dragged));
      const dx = m.previewSpineX - from;
      if (g.kind === "carry" || mb.station !== "end") startX += dx;
      if (g.kind === "carry" || mb.station !== "start") endX += dx;
    }
    return { startAbs: after.startAbs, endAbs: after.endAbs, startX, endX, bendMin: bendAbs(after) - after.startAbs };
  }

  /**
   * Where a group lands (Q85, Q86): its shift, and the nearest column, from the pointer's, where every
   * member fits in its own slots; no soft join (Q62).
   */
  function groupDrop(m: ManipState, g: GroupDrag): { moves: GroupMove[]; point: JunctionPoint } {
    const delta = groupShift(m, g, true);
    const others = occupantsOf(opts.bands.bandAtAbs(g.point.abs + delta), new Set(g.members.map((x) => x.id)));
    const pointer = m.laneMoved && m.previewSpineX != null ? columnAtSpineX(m.previewSpineX) : null;
    if (g.kind === "hinge") {
      const col = landing(pointer ?? g.point.col, () => [0], (c) => groupParts(g.members, hingeTo(g.members, delta, c), "hinge"), others).col;
      return { moves: hingeTo(g.members, delta, col), point: { abs: g.point.abs + delta, col } };
    }
    const from = g.dragged.span.startCol;
    const col = landing(pointer ?? from, () => [0], (c) => groupParts(g.members, carryBy(g.members, delta, c - from), "carry"), others).col;
    return { moves: carryBy(g.members, delta, col - from), point: { abs: g.point.abs + delta, col: g.point.col + col - from } };
  }

  /** The drop of a group: one held step for every member (CP-31); the mode follows the junction. */
  function commitGroup(m: ManipState, g: GroupDrag) {
    const { moves, point } = groupDrop(m, g);
    const same = (a: StationSpan, b: StationSpan) => a.startAbs === b.startAbs && a.endAbs === b.endAbs && sameColumns(a, b);
    if (moves.every((mv) => same(mv.before, mv.after))) return;
    for (const mv of moves) settling.add(mv.id);
    // The station dragged owns the step, whether or not the selection has caught up with the press.
    opts.persistGroup?.(moves, { id: g.dragged.id, station: g.dragged.station });
    junctionPoint.value = point;
    invalidate();
  }

  // The mode ends when the selection moves to an activity that isn't a member, or to none (Q37).
  watch(opts.selectedId, (id) => {
    const j = liveJunction();
    if (junctionPoint.value && (id == null || !j?.members.some((m) => m.id === id))) junctionPoint.value = null;
  });

  // ── Motion: one core, every activity's station coordinates (V3.4 T62 A13) ────────

  /** A drop's committed span, shown as its target until the store mirrors the save. */
  const pendingSpans = new Map<number, { startAbs: number; endAbs: number }>();
  /** Rows just dropped: they ease onto their commit on the settle spring until they rest. */
  const settling = new Set<number>();
  /**
   * A released drag's join, kept while it settles onto its partner (V3.4 T62): the touches still
   * meet, so the join ring stays (no blink to small, no pop back) and shrinks from its aim.
   */
  let settleJoin: SoftJoinContext | null = null;

  /**
   * Where a held sideways drag aims the row's stations (V3.4 T65 Q68): the dragged station, or a
   * moved body's start, in the pointer's column; a body's end keeps its offset. Undefined while the
   * drag stays in its column: its stations meet only stations in their own columns.
   */
  function aimOf(m: ManipState): SoftJoinContext["aim"] {
    if (!m.laneMoved || m.previewSpineX == null) return undefined;
    const col = columnAtSpineX(m.previewSpineX);
    const stored = opts.storedSpan(m.id);
    const startCol = pendingColumns.get(m.id)?.startCol ?? stored?.startCol ?? col;
    const endCol = pendingColumns.get(m.id)?.endCol ?? stored?.endCol ?? startCol;
    if (m.mode === "resize-start") return { start: col, end: endCol };
    if (m.mode === "resize-end") return { start: startCol, end: col };
    return { start: col, end: Math.max(0, endCol + col - startCol) };
  }

  /**
   * The slot nearest the pointer in the column the dragged station aims at (V3.4 T65 Q110): among
   * stations at one time, its join aims at the one there.
   */
  function aimSlotOf(m: ManipState): number | undefined {
    if (m.previewSpineX == null) return undefined;
    const own = pendingColumns.get(m.id) ?? opts.storedSpan(m.id);
    const aim = aimOf(m);
    const col = m.mode === "resize-end" ? (aim?.end ?? own?.endCol ?? 0) : (aim?.start ?? own?.startCol ?? 0);
    return slotsByX(m.previewSpineX)(col)[0];
  }

  /** The soft join to lay out this frame: the held drag's (aiming), or a settling drop's. */
  function liveSoftJoin(): SoftJoinContext | null {
    const m = manip.value;
    const held = m && !groupOf(m) && m.stationTime === "free" ? softJoinContextFromManip(m, aimOf(m), aimSlotOf(m)) : null;
    if (held) return held;
    if (settleJoin && (pendingSpans.has(settleJoin.aoId) || motion.coords.isMoving(settleJoin.aoId))) return settleJoin;
    settleJoin = null;
    return null;
  }

  /** How a row moves now: follow while held; settle after a drop until it rests; else change. */
  function kindOf(id: number): MotionKind {
    if (manip.value?.id === id || inGroupDrag(id)) return "follow";
    if (settling.has(id)) {
      if (pendingSpans.has(id) || pendingColumns.has(id) || motion.coords.isMoving(id)) return "settle";
      settling.delete(id);
    }
    return "change";
  }

  /**
   * A held row's stations on the pointer (G1). A station follows it sideways only once it has left
   * its press (T65); a time-only drag keeps it on its spine. Its column is decided at the drop.
   */
  function heldX(m: ManipState | null, startX: number, endX: number): { startX: number; endX: number } {
    if (m?.previewSpineX == null) return { startX, endX };
    if (m.mode === "resize-start") return { startX: m.laneMoved ? m.previewSpineX : startX, endX };
    if (m.mode === "resize-end") return { startX, endX: m.laneMoved ? m.previewSpineX : endX };
    return { startX: m.previewSpineX, endX: m.previewSpineX + endX - startX };
  }

  // ── Sort preview (V3.4 T67 Q23, Q24, Q31, Q37; CP-37) ───────────────────────

  /** The style previewed and its area: the minutes on screen when it began, fixed after (Q37). */
  const stylePreview = shallowRef<{ id: StyleId; from: number; to: number; labelMinute: number } | null>(null);
  /** The preview's columns per row, shown only: never held, written, or read by a store. */
  let previewSpans: Map<number, StationSpan> | null = null;

  /** Runs the previewed style again on what is stored now, so the preview follows the data. */
  function refreshPreview() {
    const p = stylePreview.value;
    previewSpans = p ? new Map(styleById(p.id).run(sortRows(p)).map((m) => [m.id, m.after])) : null;
  }

  /** Shows a style on screen without saving it, or ends the preview (null); the canvas glides either way. */
  function setPreview(id: StyleId | null): void {
    if (id == null && stylePreview.value == null) return;
    const range = id == null ? null : visibleRange();
    stylePreview.value = id != null && range
      ? { id, ...range, labelMinute: previewLabelMinute(range.from, range.to, opts.nowAbs?.()) }
      : null;
    syncRows();
  }

  /**
   * Where a row should be (A13.2): the drag preview while held (its rail on the pointer, G1); a
   * drop's pending span and columns until the store mirrors them; else its stored row. A running
   * Doing's end is now itself, never on a spring. A row not placed yet has no column to aim at
   * (`placed` false): it is drawn in its band's column, as before the upgrade places it.
   */
  function targetOf(id: number): { target: AoCoords; exactEnd: boolean; placed: boolean } | null {
    const stored = opts.storedSpan(id);
    const pv = previewSpans?.get(id); // a Sort preview's columns, shown only (T67 Q23, CP-37)
    if (!stored) return null;
    const held = groupHeld(id);
    if (held) {
      const target = { ...held, labelX: menusOn(id) ? MENU_LABEL_SHIFT_PX : 0 };
      return { target, exactEnd: stored.keepDoing, placed: true };
    }
    const m = manip.value?.id === id ? manip.value : null;
    const span = m ? { startAbs: m.previewStartAbs, endAbs: m.previewEndAbs } : (pendingSpans.get(id) ?? stored);
    const cols = pv ?? pendingColumns.get(id) ?? stored;
    const startCol = cols.startCol ?? 0;
    const { startX, endX } = heldX(m, stationX(startCol, cols.startSlot), stationX(cols.endCol ?? startCol, cols.endSlot));
    const labelX = menusOn(id) ? MENU_LABEL_SHIFT_PX : 0; // the label makes room for the menus (T64 Q21)
    const startAbs = Math.min(span.startAbs, span.endAbs);
    const endAbs = Math.max(span.startAbs, span.endAbs);
    const bendMin = bendAbs({ startAbs, endAbs, turnMin: pv ? pv.turnMin : stored.turnMin }) - startAbs;
    return {
      target: { startX, endX, startAbs, endAbs, labelX, bendMin },
      exactEnd: stored.keepDoing && !m,
      placed: cols.startCol != null,
    };
  }

  /** A row's coordinates as shown now: the one accessor every reader goes through (A13.3). */
  function shownOf(id: number): AoCoords | null {
    const t = targetOf(id);
    if (!t) return null;
    const shown = motion.coords.aim(id, t.target, kindOf(id), {
      exact: t.exactEnd ? ["endAbs"] : undefined,
      instant: prefersReducedMotion(),
    });
    if (motion.coords.isMoving(id)) motion.ensureMotionLoop();
    return shown;
  }

  /** Where a row's two stations are shown now, and its label's slide; null for a row not placed yet (drawn in its band's column). */
  function displayedX(id: number): { startX: number; endX: number; labelX: number; bendMin: number } | null {
    const shown = shownOf(id);
    if (!shown || targetOf(id)?.placed === false) return null;
    return { startX: shown.startX, endX: shown.endX, labelX: shown.labelX, bendMin: shown.bendMin };
  }

  /** After a store change: re-aim the rows on screen, so a change grows or slides from where it was; a preview follows the data (T67 Q23). */
  function syncRows() {
    refreshPreview();
    for (const id of motion.coords.ids()) shownOf(id);
    invalidate();
  }

  /** Home's origin moved: the minutes no longer compare, so every row starts again at its target and a preview ends (T67 CHK-2). */
  function forgetRows() {
    stylePreview.value = null;
    previewSpans = null;
    motion.coords.clear();
    leaving.clear(); // their places were counted from the old midnight
    lastLooks = new Map();
    gaps?.reset();
    invalidate();
  }

  const sameColumns = (a: StationColumns, b: StationColumns) =>
    a.startCol === b.startCol && a.endCol === b.endCol && a.startSlot === b.startSlot && a.endSlot === b.endSlot;

  /** A row's stored columns and slots, with a pending drop's on top. A drag never changes them; its drop does. */
  function columnsOf(en: CanvasEntry<R>): { startCol: number | null; endCol: number | null; startSlot: number; endSlot: number } {
    return previewSpans?.get(en.id) ?? pendingColumns.get(en.id) ?? { startCol: en.startCol, endCol: en.endCol, startSlot: en.startSlot, endSlot: en.endSlot };
  }

  /** A band's rows as places in time (absolute minutes), all but `skip` (V3.4 T69). */
  function occupantsOf(band: LaneBand<R>, skip: number | ReadonlySet<number>): Occupant[] {
    const lanes = lanesOf(band.entries);
    const skipped = (id: number) => (typeof skip === "number" ? id === skip : skip.has(id));
    return band.entries
      .filter((en) => !skipped(en.id))
      .flatMap((en) => {
        const c = columnsOf(en);
        const startCol = c.startCol ?? lanes.get(en.id) ?? 0;
        return partsOf({ ...c, startCol, endCol: c.endCol ?? startCol, startAbs: en.startAbs, endAbs: en.endAbs, turnMin: en.turnMin });
      });
  }

  /** A column's slots, nearest a pointer's X first (V3.4 T69 Q40). */
  const slotsByX = (x: number) => (col: number) => [...SLOTS].sort((a, b) => Math.abs(stationX(col, a) - x) - Math.abs(stationX(col, b) - x));

  /**
   * Each row's column in one band (V3.4 T62): stored, nothing re-packs. The start station's
   * column where the row starts, the end's on a day it continues into. A row not placed yet
   * (placed at the next boot) is packed among the others, keeping its start day's column.
   */
  function lanesOf(entries: CanvasEntry<R>[]): Map<number, number> {
    return packBand(
      entries.map((en) => {
        const { startCol, endCol } = columnsOf(en);
        const column = en.seg.openTop ? (endCol ?? startCol) : startCol;
        return {
          id: en.id,
          uuid: en.uuid,
          startMinutes: en.seg.startMinutes,
          endMinutes: en.seg.endMinutes,
          column,
          carried: column == null && en.seg.openTop ? packedLane(en.id, en.startAbs) : undefined,
        };
      }),
      () => undefined,
    );
  }

  /** Column on the band that owns `startAbs` (a continuation keeps its start day's). */
  function packedLane(id: number, startAbs: number): number {
    return lanesOf(opts.bands.bandAtAbs(startAbs).entries).get(id) ?? 0;
  }

  // ── Hit test, gestures, settle ──────────────────────────────────────────────

  function showHandles(id: number): boolean {
    return hoverHit.value?.id === id || opts.selectedId() === id || manip.value?.id === id;
  }

  function hitSpan(band: LaneBand<R>, en: CanvasEntry<R>, lane: number): HitSpan {
    const full = { start: en.startAbs - band.dayStartAbs, end: en.endAbs - band.dayStartAbs };
    const shown = displayedX(en.id);
    const st = stationsOf(en, lane, shown, columnsOf(en));
    const spineX = st.xOf(st.lane);
    const rail = railOf(band, en, st);
    return {
      id: en.id,
      isDot: en.seg.isDot,
      spineX,
      rail,
      labelSpineX: labelSpineX(rail, spineX, band.yAt(en.seg.startMinutes)) + (shown?.labelX ?? 0),
      y0: band.yAt(full.start),
      y1: band.yAt(full.end),
      bodyTop: band.yAt(en.seg.startMinutes),
      bodyBot: band.yAt(en.seg.endMinutes),
      topic: en.topic || "untitled",
      endHitR: en.endHitR,
      startMinutes: full.start,
      endMinutes: full.end,
    };
  }

  function hitTest(contentX: number, contentY: number): HitResult | MenuHit | null {
    if (contentX < AXIS_WIDTH) return null;
    const first = opts.hitFirst?.(contentX, contentY);
    if (first) return first;
    if (!scrollEl.value) return null;
    const dayH = dayHeightPx(camera.zoomPercent.value, Math.max(1, camera.viewportHeight.value));
    const band = opts.bands.bandAtY(contentY, dayH);
    if (!band || band.entries.length === 0) return null;
    const lanes = lanesOf(band.entries);
    const spans = band.entries.flatMap((en) => {
      const lane = lanes.get(en.id);
      return lane === undefined ? [] : [hitSpan(band, en, lane)];
    });
    return hitTestSpans(contentX, contentY, spans, { showExpand: showHandles, selectedId: opts.selectedId() });
  }

  function getSpan(id: number) {
    const stored = opts.storedSpan(id);
    if (!stored) return null;
    const lane = lanesOf(opts.bands.bandAtAbs(stored.startAbs).entries).get(id);
    return {
      startAbs: stored.startAbs,
      endAbs: stored.endAbs,
      originLane: lane ?? 0,
      running: stored.keepDoing,
      inPlan: stored.inPlan,
    };
  }

  /** A drop's span (with any new columns) saved at release, in one write; shown as pending until mirrored. */
  function saveDrop(
    m: ManipState,
    commit: { startAbs: number; endAbs: number; partnerId?: number },
    columns: StationColumns | null,
    turnMin?: number | null,
  ) {
    pendingSpans.set(m.id, { startAbs: Math.min(commit.startAbs, commit.endAbs), endAbs: Math.max(commit.startAbs, commit.endAbs) });
    const held = m.stationTime === "free" ? softJoinContextFromManip(m) : null;
    settleJoin = held ? { ...held, aiming: false } : null;
    const drop: DropCommit = {
      id: m.id,
      commitStartAbs: commit.startAbs,
      commitEndAbs: commit.endAbs,
      originStartAbs: m.originStartAbs,
      originEndAbs: m.originEndAbs,
      columns: columns ?? undefined,
      ...(commit.partnerId == null ? {} : { joinedTo: commit.partnerId }),
      ...(turnMin === undefined ? {} : { turnMin }),
    };
    void opts.persistSettle(drop).finally(() => {
      pendingSpans.delete(m.id);
      pendingColumns.delete(m.id);
      invalidate();
    });
  }

  /** A purely sideways drop: only the columns change. */
  function saveColumns(id: number, columns: StationColumns) {
    void opts.persistColumns(id, columns).finally(() => {
      pendingColumns.delete(id);
      invalidate();
    });
  }

  /**
   * Sideways drop (V3.4 T62 Q16, Q30): the nearest free column at the drop, on the chronological
   * start day; nothing else moves. A turned row shifts both stations alike (B4). Checked against
   * the committed span, so a drop the soft join pulls onto a partner's end takes the partner's
   * column (Q19; touching ends don't block it). Holds the columns as pending (the motion core eases
   * the Line there); returns them, or null when they did not change.
   */
  /** Where a body dropped at `previewSpineX` lands (B4; T69 Q40): the whole Line shifts alike. Null for a row not in the band. */
  function bodyColumns(m: ManipState, previewSpineX: number, committed: { startAbs: number; endAbs: number }): { now: StationColumns; next: StationColumns } | null {
    const band = opts.bands.bandAtAbs(Math.min(m.previewStartAbs, m.previewEndAbs));
    const dragged = band.entries.find((en) => en.id === m.id);
    if (!dragged) return null;
    const c = columnsOf(dragged);
    const from = c.startCol ?? lanesOf(band.entries).get(m.id) ?? 0;
    const endFrom = c.endCol ?? from;
    const make = (col: number, slot: number): StationColumns => ({
      startCol: col,
      endCol: Math.max(0, endFrom + col - from),
      startSlot: slot,
      endSlot: Math.max(-1, Math.min(1, c.endSlot + slot - c.startSlot)),
    });
    const span = { startAbs: Math.min(committed.startAbs, committed.endAbs), endAbs: Math.max(committed.startAbs, committed.endAbs), turnMin: dragged.turnMin };
    const place = landing(columnAtSpineX(previewSpineX), slotsByX(previewSpineX), (col, slot) => partsOf({ ...make(col, slot), ...span }), occupantsOf(band, m.id));
    return { now: { ...c, startCol: from, endCol: endFrom }, next: make(place.col, place.slot) };
  }

  function dropColumns(m: ManipState, previewSpineX: number, committed: { startAbs: number; endAbs: number }): StationColumns | null {
    const cols = bodyColumns(m, previewSpineX, committed);
    if (!cols || sameColumns(cols.next, cols.now)) return null;
    pendingColumns.set(m.id, cols.next);
    return cols.next;
  }

  /**
   * Where a dropped station aims (V3.4 T69 Q40): the soft join partner's station at `abs` (any role,
   * Q36), its slot tried first; else the pointer's column, its slots nearest the pointer first.
   */
  function stationAim(m: ManipState, abs: number, partnerId: number | undefined, band: LaneBand<R>): { col: number; order: (col: number) => number[] } {
    const x = m.previewSpineX ?? 0;
    const partner = partnerId == null ? undefined : band.entries.find((en) => en.id === partnerId);
    if (partner) {
      const c = columnsOf(partner);
      const startCol = c.startCol ?? lanesOf(band.entries).get(partner.id) ?? 0;
      const atStart = Math.abs(partner.startAbs - abs) <= Math.abs(partner.endAbs - abs);
      const col = atStart ? startCol : (c.endCol ?? startCol);
      const slot = atStart ? c.startSlot : c.endSlot;
      return { col, order: (k) => (k === col ? [slot, ...slotsByX(x)(k).filter((s) => s !== slot)] : slotsByX(x)(k)) };
    }
    return { col: columnAtSpineX(x), order: slotsByX(x) };
  }

  /**
   * A dropped station (V3.4 T65 Q4–Q7): the nearest column free over the part it holds (start to bend,
   * or bend to end) at the drop, aimed at the pointer or the soft join's partner; the bend kept,
   * reset or cleared; with the span before it (columns resolved). Null for a row the shell can't place.
   */
  function dropStation(
    m: ManipState,
    committed: { startAbs: number; endAbs: number },
    partnerId?: number,
  ): { before: StationSpan; after: StationSpan } | null {
    const station = m.mode === "resize-start" ? "start" : "end";
    const stored = opts.storedSpan(m.id);
    const abs = station === "start" ? committed.startAbs : committed.endAbs;
    const band = opts.bands.bandAtAbs(abs);
    if (!stored) return null;
    const startCol = stored.startCol ?? lanesOf(band.entries).get(m.id) ?? 0;
    const before: StationSpan = {
      startAbs: m.originStartAbs,
      endAbs: m.originEndAbs,
      startCol,
      endCol: stored.endCol ?? startCol,
      startSlot: stored.startSlot,
      endSlot: stored.endSlot,
      turnMin: stored.turnMin,
    };
    // Moved only in time: its column and slot stay.
    if ((!m.laneMoved || m.previewSpineX == null) && partnerId == null) {
      return { before, after: placeStation(before, station, abs, station === "start" ? before.startCol : before.endCol) };
    }
    const aim = stationAim(m, abs, partnerId, band);
    const mine = (span: StationSpan) => {
      const parts = partsOf(span);
      return [station === "start" ? parts[0] : parts[parts.length - 1]];
    };
    // A join tries its partner's slot first (Q95, Q110); a plain drop takes the centre when alone (T69).
    const place = landing(aim.col, aim.order, (col, slot) => mine(placeStation(before, station, abs, col, slot)), occupantsOf(band, m.id), partnerId == null);
    return { before, after: placeStation(before, station, abs, place.col, place.slot) };
  }

  /** A station's drop: its time through the soft join, its column and bend; saved once. */
  function commitStation(m: ManipState, commit: { startAbs: number; endAbs: number; partnerId?: number } | "skip") {
    const committed = commit === "skip" ? { startAbs: m.originStartAbs, endAbs: m.originEndAbs } : commit;
    const drop = dropStation(m, committed, commit === "skip" ? undefined : commit.partnerId);
    if (!drop) return;
    const { before, after } = drop;
    const columns: StationColumns = { startCol: after.startCol, endCol: after.endCol, startSlot: after.startSlot, endSlot: after.endSlot };
    const colsChanged = !sameColumns(columns, before);
    const bendChanged = after.turnMin !== before.turnMin;
    const timeChanged = committed.startAbs !== m.originStartAbs || committed.endAbs !== m.originEndAbs;
    if (!colsChanged && !bendChanged && !timeChanged) return;
    if (colsChanged) pendingColumns.set(m.id, columns);
    saveDrop(m, { ...committed, ...(commit === "skip" ? {} : { partnerId: commit.partnerId }) }, colsChanged ? columns : null, bendChanged ? after.turnMin : undefined);
  }

  /** Default commit: soft-join pull + the zoom's snap against the band of the moved end. */
  function softJoinCommit(m: ManipState, step: number) {
    const band = opts.bands.bandAtAbs(m.mode === "resize-end" ? m.previewEndAbs : m.previewStartAbs);
    const lanes = lanesOf(band.entries);
    const spans = band.entries.map((en) => {
      const c = columnsOf(en);
      const lane = c.startCol ?? lanes.get(en.id) ?? 0;
      return {
        id: en.id,
        start: en.startAbs - band.dayStartAbs,
        end: en.endAbs - band.dayStartAbs,
        colour: en.colour || "#888",
        lane,
        endLane: c.endCol ?? lane,
        startSlot: c.startSlot,
        endSlot: c.endSlot,
      };
    });
    const aim = aimOf(m);
    const slot = aimSlotOf(m);
    const partner = softJoinPartner(m, spans, aim, slot);
    return { ...applySoftJoinSnap(m, band.dayStartAbs, spans, step, aim, slot), ...(partner == null ? {} : { partnerId: partner }) };
  }

  /** A release: a group's drop (junction mode), a click (a start's opens its join picker, Q98), or a drop. */
  async function commitManip(m: ManipState) {
    const group = groupOf(m);
    const unchanged =
      !m.moved && !m.laneMoved && m.previewStartAbs === m.originStartAbs && m.previewEndAbs === m.originEndAbs;
    if (group) commitGroup(m, group);
    else if (!unchanged) commitDrop(m);
    else if (m.mode === "resize-start") openJoinPicker(m.id, "start");
    manip.value = null;
  }

  /** A drop: a station's, or a body's (its time through the snap and soft join, its columns if sideways). */
  function commitDrop(m: ManipState) {
    const step = snapStep();
    // A station whose time isn't free (the plan's, now) keeps its times and joins nothing; only its column moves (V3.4 T74 Q2, Q5).
    const commit = m.stationTime === "free" ? (opts.commitSnap?.(m, step) ?? softJoinCommit(m, step)) : "skip";
    settling.add(m.id); // from the drag's follow to the drop's settle, without a seam (G2)
    if (m.mode === "resize-start" || m.mode === "resize-end") {
      commitStation(m, commit);
      return;
    }
    const sideways = m.laneMoved && (m.mode === "move" || m.mode === "dot");
    const committed = commit === "skip" ? { startAbs: m.previewStartAbs, endAbs: m.previewEndAbs } : commit;
    const columns = sideways && m.previewSpineX != null ? dropColumns(m, m.previewSpineX, committed) : null;
    if (commit !== "skip" && !isParked(m, commit)) saveDrop(m, commit, columns);
    else if (columns) saveColumns(m.id, columns);
  }

  /** Dropped where it started, on its stored span: nothing to settle or save. */
  function isParked(m: ManipState, commit: { startAbs: number; endAbs: number }): boolean {
    return (
      commit.startAbs === m.originStartAbs &&
      commit.endAbs === m.originEndAbs &&
      Math.abs(m.previewStartAbs - m.originStartAbs) < 0.05 &&
      Math.abs(m.previewEndAbs - m.originEndAbs) < 0.05
    );
  }

  function setHoverCursor(zone: string | null) {
    const el = scrollEl.value;
    if (!el) return;
    const m = manip.value;
    if (m) {
      el.style.cursor = m.mode === "move" || m.mode === "dot" ? "grabbing" : "ns-resize";
    } else if (zone === "endpoint-start" || zone === "endpoint-end" || zone === "expand-start" || zone === "expand-end") {
      el.style.cursor = "ns-resize";
    } else if (zone === "body" || zone === "dot") {
      el.style.cursor = "grab";
    } else if (zone === "gap") {
      el.style.cursor = "pointer";
    } else {
      el.style.cursor = "crosshair";
    }
  }

  const {
    preview,
    manip,
    hoverHit,
    hoverGap,
    precision,
    ghostPointerContentX,
    abortPrecision,
    abortIncompleteCreate,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
    onKeydown,
    stopEdgeScroll,
  } = useCanvasGestures({
    clock,
    createMethod: opts.createMethod,
    precisionBusy: opts.precisionBusy,
    getScrollEl: () => scrollEl.value,
    hitTest,
    getSpan,
    persist: async (startAbs, endAbs, reason, xs) => {
      if (reason !== "create") return;
      const c = createAims({ startAbs, endAbs, ...xs });
      const row = await opts.persistCreate(c.startAbs, c.endAbs, c.aim);
      // The ghost becomes the row: it settles from where the ghost showed, as a drop, while it draws out (V3.4 T73 Q16).
      motion.coords.rekey(GHOST_ID, row.id, c.pointerIsStart);
      settling.add(row.id);
      return row;
    },
    onInvalidate: invalidate,
    onSelect: onSelectHit,
    onEmptyDown: opts.onEmptyDown,
    rejectCreateAt: opts.rejectCreateAt,
    onCreated: opts.onCreated,
    onCommitManip: commitManip,
    onPendingEndClick: async (id, zone) => {
      openJoinPicker(id, stationOfZone(zone, isDotNow(id))); // a click on an end or a Dot (Q98)
      return true;
    },
    gapAt: (x, yy) => (gaps && !gapsHidden() ? gaps.at({ x, y: yy }) : null),
    onGapClick: async (ghost) => { await gaps?.click(ghost); },
    onManipPreview: () => motion.ensureMotionLoop(),
    onSpecialHit: opts.onSpecialHit,
    viewOnly: () => stylePreview.value != null,
    setHoverCursor,
    onEdgeScroll: () => {
      syncScroll();
      invalidate();
    },
  });

  const motion = useCanvasMotion({ onInvalidate: invalidate });

  // ── Station menus (V3.4 T65 Q28, CP-29) ─────────────────────────────────────

  /** A Line is being drawn or placed, a sort previewed, or a day picked. */
  function placing(): boolean {
    return preview.value != null || stylePreview.value != null || precision.value.phase !== "idle" || camera.dayPickActive.value;
  }

  /** Menus hide while any drag runs (Q5), and in day-pick. */
  function menusHidden(): boolean {
    return manip.value != null || placing();
  }

  /** The selected row shows its station menus now. */
  function menusOn(id: number): boolean {
    return opts.selectedId() === id && !menusHidden();
  }

  /** A row's position now, columns resolved (a row not placed yet: its packed column). */
  function stationSpanOf(id: number) {
    const s = opts.storedSpan(id);
    if (!s) return null;
    const startCol = s.startCol ?? packedLane(id, s.startAbs);
    return {
      startAbs: s.startAbs,
      endAbs: s.endAbs,
      startCol,
      endCol: s.endCol ?? startCol,
      startSlot: s.startSlot,
      endSlot: s.endSlot,
      turnMin: s.turnMin,
      running: s.keepDoing,
      inPlan: s.inPlan,
    };
  }

  /** A station move from a menu, a key or the join picker's tick: one held move, as a drop (T68); `joinedTo` names a join, `menuVerb` a Straighten or an Auto turn. */
  function persistMove(id: number, before: StationSpan, after: StationSpan, extra: Pick<DropCommit, "joinedTo" | "menuVerb"> = {}) {
    const columnsMoved = !sameColumns(after, before);
    void opts.persistSettle({
      id,
      ...extra,
      commitStartAbs: after.startAbs,
      commitEndAbs: after.endAbs,
      originStartAbs: before.startAbs,
      originEndAbs: before.endAbs,
      ...(columnsMoved ? { columns: { startCol: after.startCol, endCol: after.endCol, startSlot: after.startSlot, endSlot: after.endSlot } } : {}),
      ...(after.turnMin === before.turnMin ? {} : { turnMin: after.turnMin }),
    });
    invalidate();
  }

  /**
   * Auto turn (T67 Q6, Q21): the row's Line placed by the Curve button's style, every row around it
   * pinned, so its junction stations stay; a running Doing's end moves column too, its time kept (V3.4 T74 Q16).
   * One held move, "Auto turn for [AO]"; nothing to change, no step.
   */
  function autoTurn(id: number, before: StationSpan & RowFacts) {
    const span = spanOnly(before);
    const rows: SortRow[] = sortRows({ from: span.startAbs, to: span.endAbs }).map((r) => (r.id === id ? { id, span, pinned: false } : { ...r, pinned: true }));
    const move = styleById(lastCurve.value).run(rows).find((m) => m.id === id);
    if (move) persistMove(id, span, move.after, { menuVerb: "autoTurn" });
  }

  const stationMenus = createStationMenus({
    selected: () => {
      const s = selectedStation();
      return s && { id: s.id, station: s.station };
    },
    pick: pickStation,
    span: stationSpanOf,
    range: () => ({ min: 0, max: opts.clock.maxAbs() }),
    nowAbs: opts.nowAbs,
    canPlay: opts.canPlay,
    onDoing: opts.onDoing,
    persist: persistMove,
    junction: (id, station) => {
      const j = junctionOf(id, station);
      if (!j) return null;
      const on = liveJunction();
      return junctionFacts(j.members, !!on && samePoint(on.point, j.point));
    },
    toggleJunction,
    moveJunction,
    // Among the start's day's rows, as a drop (an overnight Line's other day: MF-77).
    straighten: (id, before) => persistMove(id, before, straightenSpan(before, occupantsOf(opts.bands.bandAtAbs(before.startAbs), id)), { menuVerb: "straighten" }),
    autoTurn,
  });

  /** Where the selected row's stations are shown this frame (view px), or null while the menus hide. */
  function menuAnchors(frame: PaintFrame): MenuAnchors {
    const id = opts.selectedId();
    if (id == null || menusHidden()) return null;
    const shown = shownOf(id);
    if (!shown) return null;
    const x = displayedX(id) ?? { startX: laneSpineX(packedLane(id, shown.startAbs)), endX: laneSpineX(packedLane(id, shown.startAbs)) };
    return { id, start: { x: x.startX, y: frame.yView(shown.startAbs) }, end: { x: x.endX, y: frame.yView(shown.endAbs) } };
  }

  /** The keys work with focus on the canvas or its menus (Q46): the canvas takes it on a press, no ring. */
  function focusCanvas() {
    scrollEl.value?.focus({ preventScroll: true });
  }

  /** A station's delete opened from its menus: the station becomes the selected one, as a button's click does (V3.4 T70 Q9). */
  function menuPick(station: StationKey) {
    const id = opts.selectedId();
    if (id != null) pickStation(id, station);
  }

  /** A station menu button (Q47: its station becomes the selected one). */
  function menuAct(station: StationKey, action: MenuAction, shift: boolean) {
    const id = opts.selectedId();
    if (id == null) return;
    focusCanvas();
    stationMenus.act(id, station, action, shift);
  }

  /**
   * ↑ / ↓ and Tab on the canvas or its menus (Q21, Q46); undo's guard, and nothing mid-drag. Esc with
   * junction mode on turns it off and keeps the selection: the editor never sees it (Q48).
   */
  function onStationKey(e: KeyboardEvent) {
    if (manip.value != null || stylePreview.value != null || overlayOwnsKeys()) return;
    if (e.key === "Escape" && joinPicker.value) {
      e.preventDefault();
      e.stopPropagation();
      closeJoinPicker();
      return;
    }
    if (e.key === "Escape" && liveJunction()) {
      e.preventDefault();
      e.stopPropagation();
      junctionPoint.value = null;
      invalidate();
      return;
    }
    if (stationMenus.onKey(e)) invalidate();
  }

  // ── Gap ghosts (V3.4 T80) ───────────────────────────────────────────────────

  const gaps = opts.gaps
    ? createGapGhosts({
        source: opts.gaps,
        rows: () => gapRows(opts.gaps!),
        now: () => opts.nowAbs?.() ?? 0,
        contentYAtAbs: opts.contentYAtAbs,
        stamp: opts.stamp,
        motion,
        onInvalidate: invalidate,
      })
    : null;

  /** They hide while anything is dragged, placed, joined or previewed; a press or a selection alone hides nothing (Q10). */
  function gapsHidden(): boolean {
    const dragging = !!manip.value && (manip.value.moved || manip.value.laneMoved);
    return dragging || placing() || joinPicker.value != null || liveJunction() != null;
  }

  /** The activities a ghost in view can depend on: a ghost, and its gap, are a day long at most. */
  function gapRows(source: GapSource, range = visibleRange()): GapRow[] {
    if (!range) return [];
    return idsAround(range, 2).flatMap((id) => {
      const span = stationSpanOf(id);
      const times = source.savedTimes(id);
      return span && times ? [{ id, span, ...times }] : [];
    });
  }

  // The list offers only the exact gap. The canvas can also offer overlapping alternatives.
  function listGaps(midnight: number): GapGhost[] {
    const source = opts.gaps;
    if (!source || stylePreview.value || gapsHidden()) return [];
    const end = midnight + DAY_MIN;
    const rows = gapRows(source, { from: midnight, to: end });
    return gapGhosts(rows, opts.nowAbs?.() ?? 0, source.limitMin()).filter(g =>
      g.first && g.from.abs >= midnight && g.to.abs <= end);
  }

  async function fillGap(ghost: GapGhost) {
    if (!gaps || stylePreview.value || gapsHidden()) return null;
    return gaps.click(ghost);
  }

  // ── Paint ──────────────────────────────────────────────────────────────────

  function sizeCanvas(canvas: HTMLCanvasElement, cssW: number, cssH: number, dpr: number) {
    if (canvas.width === Math.floor(cssW * dpr) && canvas.height === Math.floor(cssH * dpr)) return;
    canvas.width = Math.floor(cssW * dpr);
    canvas.height = Math.floor(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
  }

  function makeFrame(canvas: HTMLCanvasElement, host: HTMLElement, c: CanvasColours): PaintFrame | null {
    const dpr = window.devicePixelRatio || 1;
    const cssW = host.clientWidth;
    const cssH = host.clientHeight;
    const zoom = camera.zoomPercent.value;
    const vh = Math.max(1, camera.viewportHeight.value || cssH);
    const dayH = dayHeightPx(zoom, vh);
    const hourH = hourHeightPx(zoom, vh);
    const dayPick = camera.dayPickActive.value;
    const showAxisText = camera.axisChromeVisible.value;
    const top = host.scrollTop;
    sizeCanvas(canvas, cssW, cssH, dpr);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return {
      ctx,
      cssW,
      cssH,
      zoom,
      vh,
      dayH,
      hourH,
      dayPick,
      showAxisText,
      // Day-pick thins the grid; axis text (when shown) keeps the full hour set.
      axisLabelStep: showAxisText ? hourLabelStep(hourH) : 6,
      halfTicks: !dayPick && showHalfHourTicks(hourH),
      top,
      c,
      yView: (abs) => opts.contentYAtAbs(abs, dayH) - top,
    };
  }

  // ── The column guide (V3.4 T69 Q13–Q20) ────────────────────────────────────

  let guideAlpha = 0;
  let guideAt = 0;
  type GuidePlace = { x: number; y: number; labelTop: number; land: { col: number } };
  let lastGuide: GuidePlace | null = null;

  /** Where a held drag would land: a station's column, or a body's start's; a junction's group, its point's or the carried row's (Q89). */
  function manipLanding(m: ManipState): { col: number } {
    const group = groupOf(m);
    if (group) {
      const drop = groupDrop(m, group);
      return { col: group.kind === "hinge" ? drop.point.col : (drop.moves.find((mv) => mv.id === m.id)?.after.startCol ?? 0) };
    }
    const committed = { startAbs: m.previewStartAbs, endAbs: m.previewEndAbs };
    if (m.mode === "resize-start" || m.mode === "resize-end") {
      const after = dropStation(m, committed)?.after;
      if (!after) return { col: 0 };
      return { col: m.mode === "resize-start" ? after.startCol : after.endCol };
    }
    const own = pendingColumns.get(m.id) ?? opts.storedSpan(m.id);
    if (!m.laneMoved || m.previewSpineX == null) return { col: own?.startCol ?? 0 };
    return { col: bodyColumns(m, m.previewSpineX, committed)?.next.startCol ?? 0 };
  }

  /**
   * A new Line's two points (`startAbs` at `fromX`, `endAbs` at `toX`, in the order they were put) in
   * time order, each station aimed at its own point's column and its slot nearest it (V3.4 T73 Q1, Q5).
   */
  function createAims(p: CreatePoints): { startAbs: number; endAbs: number; aim: StationColumns; pointerIsStart: boolean } {
    const pointerIsStart = p.endAbs < p.startAbs;
    const [startX, endX] = pointerIsStart ? [p.toX, p.fromX] : [p.fromX, p.toX];
    const aimOf = (x: number) => {
      const col = columnAtSpineX(x);
      return { col, slot: slotsByX(x)(col)[0] };
    };
    const s = aimOf(startX);
    const e = aimOf(endX);
    return {
      startAbs: Math.min(p.startAbs, p.endAbs),
      endAbs: Math.max(p.startAbs, p.endAbs),
      aim: { startCol: s.col, startSlot: s.slot, endCol: e.col, endSlot: e.slot },
      pointerIsStart,
    };
  }

  /** Where a Line being created lands, by the store's rule and slot order (V3.4 T73 Q2, Q4). */
  function createLanding(p: CreatePoints) {
    const c = createAims(p);
    const span = { start: c.startAbs, end: c.endAbs };
    const others = occupantsOf(opts.bands.bandAtAbs(c.startAbs), -1);
    const columns = newLineLanding(span, aimAt(c.aim.startCol, c.aim.startSlot), aimAt(c.aim.endCol, c.aim.endSlot), others);
    return { ...c, columns };
  }

  /**
   * The create ghost's two points as the gesture holds them (V3.4 T73 Q9, Q11, Q12): the first put
   * (`startAbs`, `fromX`: a draw's press, precision's placed start) and the pointer (`endAbs`, `toX`).
   * `anchored`: the first is put, so it eases onto its station; while precision's first click is held
   * it is the pointer itself. Null when nothing is being created.
   */
  function ghostPoints(cssW: number): (CreatePoints & { anchored: boolean }) | null {
    const d = preview.value;
    if (d) return { startAbs: d.startAbs, endAbs: d.endAbs, fromX: d.fromX, toX: d.spineX, anchored: true };
    const p = precision.value;
    const rawX = ghostPointerContentX.value ?? p.startSpineX;
    if (rawX == null) return null;
    const x = clampGhostSpineX(rawX, cssW);
    if (p.phase === "holding_start" && p.ghostAbs != null) return { startAbs: p.ghostAbs, endAbs: p.ghostAbs, fromX: x, toX: x, anchored: false };
    if ((p.phase === "start_committed" || p.phase === "holding_end") && p.startAbs != null) {
      return { startAbs: p.startAbs, endAbs: p.ghostAbs ?? p.startAbs, fromX: p.startSpineX ?? x, toX: x, anchored: true };
    }
    return null;
  }

  /**
   * The ghost on the motion core, as a held station drag (V3.4 T73 Q9, Q14): the pointer's station
   * follows the pointer, never snapped to a column; the first put eases from where it was put onto its
   * landed station (column and slot) and glides if that landing changes.
   */
  function aimGhost(g: CreatePoints & { anchored: boolean }): AoCoords {
    const land = createLanding(g);
    const c = land.columns;
    const anchorX = land.pointerIsStart ? stationX(c.endCol, c.endSlot) : stationX(c.startCol, c.startSlot);
    // Its bend centred, in minutes from its earlier point, as it paints and as a new row keeps it (Q16).
    const bendMin = Math.abs(g.endAbs - g.startAbs) / 2;
    const target = { startX: g.anchored ? anchorX : g.toX, endX: g.toX, startAbs: g.startAbs, endAbs: g.endAbs, labelX: 0, bendMin };
    const shown = motion.coords.aim(GHOST_ID, target, "follow", {
      from: { startX: g.fromX },
      kinds: { startX: g.anchored ? "settle" : "follow" },
      exact: ["startAbs"],
      instant: prefersReducedMotion(),
    });
    if (motion.coords.isMoving(GHOST_ID)) motion.ensureMotionLoop();
    return shown;
  }

  /** The ghost of a Line being created, where its stations are shown, its Line by `railOf`'s formula (V3.4 T73 Q4, Q9). */
  function paintCreateGhost(frame: PaintFrame, g: CreatePoints & { anchored: boolean }, step: number) {
    const shown = aimGhost(g);
    const first = { x: shown.startX, y: frame.yView(shown.startAbs) };
    const pointer = { x: shown.endX, y: frame.yView(shown.endAbs) };
    const startAbs = Math.min(g.startAbs, g.endAbs);
    const endAbs = Math.max(g.startAbs, g.endAbs);
    const [from, to] = pointer.y < first.y ? [pointer, first] : [first, pointer];
    const pts = endAbs === startAbs ? [first] : linePath(from, to, bendCentreY(from.y, to.y, null, endAbs - startAbs)).points;
    paintDrawGhost(frame, { pts, startAbs, endAbs }, opts.stamp, step);
  }

  /** The column the pointer's station lands in, for the guide. */
  function ghostLanding(g: CreatePoints): { col: number } {
    const l = createLanding(g);
    return { col: l.pointerIsStart ? l.columns.startCol : l.columns.endCol };
  }

  /** The guide's place this frame: the pointer, the dragged row's top and the landing while a drag or a create runs (Q14; T73 Q9); null otherwise. */
  function guideNow(frame: PaintFrame): GuidePlace | null {
    const m = manip.value;
    if (m?.moved && m.pointerAbs != null && m.pointerX != null) {
      const labelTop = frame.yView(Math.min(m.previewStartAbs, m.previewEndAbs));
      return { x: m.pointerX, y: frame.yView(m.pointerAbs), labelTop, land: manipLanding(m) };
    }
    const g = ghostPoints(frame.cssW);
    if (g) return { x: g.toX, y: frame.yView(g.endAbs), labelTop: frame.yView(Math.min(g.startAbs, g.endAbs)), land: ghostLanding(g) };
    return null;
  }

  /** The guide this frame, or null while it is faded out. */
  function guideSpec(frame: PaintFrame): GuideSpec | null {
    if (guideAlpha <= 0 || !lastGuide) return null;
    const colours = { line: frame.c.border, number: frame.c.muted, aim: frame.c.text };
    return { ...lastGuide, alpha: guideAlpha, height: frame.cssH, colours };
  }

  /** On while a drag runs, off at release, fading over 150ms (at once with reduce motion; Q14, Q20); its edges, under the activities. */
  function paintGuide(frame: PaintFrame) {
    const now = performance.now();
    const dt = guideAt ? (now - guideAt) / 1000 : 0;
    guideAt = now;
    const at = guideNow(frame);
    if (at) lastGuide = at;
    const target = at ? 1 : 0;
    if (prefersReducedMotion()) guideAlpha = target;
    else guideAlpha = target > guideAlpha ? Math.min(1, guideAlpha + dt / GUIDE_FADE_S) : Math.max(0, guideAlpha - dt / GUIDE_FADE_S);
    if (guideAlpha !== target) invalidate();
    else if (target === 0) guideAt = 0; // at rest: the next drag fades in from its first frame
    const g = guideSpec(frame);
    if (g) paintColumnEdges(frame.ctx, g);
  }

  /** The guide's numbers, over the activities so a Line on the main lane doesn't hide them (V3.4 T75 F1). */
  function paintGuideNumbers(frame: PaintFrame) {
    const g = guideSpec(frame);
    if (g) paintColumnNumbers(frame.ctx, g);
  }

  /** One band's activities, after every band's grid (and the guide) is down. */
  function paintBodies(frame: PaintFrame, band: LaneBand<R>) {
    if (band.entries.length > 0) {
      paintBandBodies(frame, band, {
        lanes: lanesOf(band.entries),
        displayedX,
        columnsOf,
        joinScale: (node) => motion.joinScaleForNode(node),
        labelOpen: (id, open) => motion.labelOpenFor(id, open),
        moving: (id) => manip.value?.id === id || pendingSpans.has(id) || pendingColumns.has(id) || motion.coords.isTravelling(id),
        presence: (id) => motion.presenceOf(id),
        onLook: keepLook,
        hoveredId: manip.value ? null : (hoverHit.value?.id ?? hooks.hoveredRow?.() ?? null),
        softJoin: liveSoftJoin(),
        selectedId: opts.selectedId(),
        selectedStation: selectedStation()?.station ?? null,
        junctionMode: liveJunction()?.point ?? null,
        showHandles,
        stamp: opts.stamp,
        hooks,
      });
    }
    hooks.afterBand?.(frame, band);
  }

  /** Draw ghost, manip indicator and precision chrome, over every band. */
  function paintLiveChrome(frame: PaintFrame) {
    const step = snapStep();
    const ghost = ghostPoints(frame.cssW);
    if (ghost) paintCreateGhost(frame, ghost, step);
    const m = manip.value;
    if (m?.moved && m.stationTime === "free") {
      // Column follows the chronological start day; a held station's time doesn't move, so no tag (V3.4 T74 Q2).
      const lane = lanesOf(opts.bands.bandAtAbs(Math.min(m.previewStartAbs, m.previewEndAbs)).entries).get(m.id);
      const shown = displayedX(m.id);
      const heldX = m.mode === "resize-end" ? shown?.endX : shown?.startX;
      paintManipIndicator(frame, m, heldX ?? laneSpineX(lane ?? 0), opts.stamp, step);
    }
    const p = precision.value;
    paintAxisBorder(frame);
    if (p.phase !== "idle") paintPrecisionCue(frame, p.phase);
  }

  /** One frame; false when the colour tokens are not readable yet (try again next frame). */
  function paint(): boolean {
    const canvas = canvasEl.value;
    const host = scrollEl.value;
    if (!canvas || !host) return true;
    colours ??= readCanvasColours();
    if (!colours) return false;
    const frame = makeFrame(canvas, host, colours);
    if (!frame) return true;
    hooks.beginFrame?.(frame);
    frame.ctx.fillStyle = frame.c.bg;
    frame.ctx.fillRect(0, 0, frame.cssW, frame.cssH);
    frame.ctx.fillStyle = frame.c.axisBg;
    frame.ctx.fillRect(0, 0, AXIS_WIDTH, frame.cssH);
    opts.grid.beforeDays?.(frame);
    // Every day's grid first (each fills its day), then the guide's edges over them all, then the join picker's ghosts (T76 Q1), then the activities
    // (V3.4 T69 Q15: the edges lie on the background, under every activity), then the guide's numbers (T75 F1).
    const bands = opts.bands.paintBands(frame.top, frame.cssH, frame.dayH);
    for (const band of bands) paintGrid(frame, band.days, opts.grid, loadIn.slot);
    paintGuide(frame);
    const sp = stylePreview.value;
    if (sp) paintPreviewWatermark(frame, sp.labelMinute, styleById(sp.id).name);
    gaps?.paint(frame, gapsHidden(), hoverGap.value);
    ghostFade = frameGhosts(frame);
    paintGhostLines(frame.ctx, lastGhosts, ghostFade, frame.c.muted); // under every Line and station (V3.4 T76 Q1)
    frameLooks = new Map();
    for (const band of bands) paintBodies(frame, band);
    lastLooks = frameLooks;
    paintLeaving(frame);
    paintGhostRings(frame.ctx, lastGhosts, ghostFade, frame.c.muted, frame.c.text); // over the station each would join
    motion.pruneAfterPaint();
    hooks.afterBodies?.(frame);
    if (sp) paintPreviewFrame(frame, sp.from, sp.to);
    paintGuideNumbers(frame);
    gaps?.paintTimes(frame, hoverGap.value);
    paintLiveChrome(frame);
    stationMenus.update(menuAnchors(frame), frame.cssH);
    return true;
  }

  function loop() {
    if (loadIn.isActive() || opts.keepDrawing?.()) needsDraw = true;
    if (needsDraw) needsDraw = !paint();
    rafId = requestAnimationFrame(loop);
  }

  // ── Axis load-in ───────────────────────────────────────────────────────────

  function startAxisLoadIn(retried = false) {
    if (prefersReducedMotion()) return;
    applyPendingScroll();
    const host = scrollEl.value;
    let roster = new Map<string, number>();
    if (host) {
      const vh = Math.max(1, camera.viewportHeight.value || host.clientHeight);
      const hourH = hourHeightPx(camera.zoomPercent.value, vh);
      roster = buildLoadInRoster({
        days: opts.bands.gridDays(host.scrollTop, host.clientHeight, dayHeightPx(camera.zoomPercent.value, vh), 2),
        hourH,
        step: hourLabelStep(hourH),
        cssH: host.clientHeight,
        labelKey: opts.grid.labelKey,
      });
    }
    if (roster.size === 0 && !retried) {
      requestAnimationFrame(() => startAxisLoadIn(true));
      return;
    }
    if (roster.size === 0) loadIn.stop();
    else loadIn.start(roster);
    invalidate();
  }

  // ── Scroll and wheel ───────────────────────────────────────────────────────

  function syncScroll() {
    const el = scrollEl.value;
    if (!el) return;
    camera.setScrollTop(el.scrollTop);
    camera.syncFocusedFromScroll();
  }

  function onScroll() {
    syncScroll();
    invalidate();
  }

  function applyPendingScroll() {
    const pending = camera.takePendingScroll();
    const el = scrollEl.value;
    if (pending == null || !el) return;
    el.scrollTop = pending;
    syncScroll();
    invalidate();
  }

  const scrollCoast = createScrollCoast({
    blocked: () => camera.dayPickActive.value,
    getTop: () => scrollEl.value?.scrollTop ?? 0,
    getMax: () => {
      const el = scrollEl.value;
      return el ? Math.max(0, el.scrollHeight - el.clientHeight) : 0;
    },
    setTop: (top) => {
      const el = scrollEl.value;
      if (!el) return;
      el.scrollTop = top;
      syncScroll();
      invalidate();
    },
  });

  function onCanvasPointerDown(e: PointerEvent) {
    scrollCoast.stop();
    camera.stopScrollAnim(); // a press reads a still camera (V3.4 T77 Q6)
    focusCanvas();
    if (joinPicker.value) {
      const i = ghostIndexAt(e);
      if (i >= 0) {
        const el = scrollEl.value!;
        const rect = el.getBoundingClientRect();
        joinChoice.value = { index: i, x: e.clientX - rect.left, y: e.clientY - rect.top };
        e.preventDefault?.();
        invalidate();
        return;
      }
      // A press elsewhere closes it (Q98); one on the clicked station keeps it, so a click there doesn't
      // close and reopen it (T70 Q18); a drag from there still closes it.
      if (!ghostsAt(e)?.onStation) closeJoinPicker();
    }
    onPointerDown(e);
  }

  /**
   * Where the pointer is over the canvas (view px), for the station menus' hover boxes (V3.4 T70 Q10);
   * null off the canvas, over the menus too (they sit beside it and report their own hover).
   */
  const menuPointer = shallowRef<{ x: number; y: number } | null>(null);

  function onCanvasPointerLeave() {
    menuPointer.value = null;
    onPointerLeave();
  }

  /** Hovering a ghost strengthens it (Q104). */
  function onCanvasPointerMove(e: PointerEvent) {
    const r = scrollEl.value?.getBoundingClientRect();
    if (r) menuPointer.value = { x: e.clientX - r.left, y: e.clientY - r.top };
    if (joinPicker.value) {
      const i = ghostIndexAt(e);
      if (i !== joinHover.value) {
        joinHover.value = i;
        invalidate();
      }
    }
    onPointerMove(e);
  }

  function onWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey) {
      scrollCoast.stop();
      if (camera.dayPickActive.value) return;
      e.preventDefault();
      const el = scrollEl.value;
      if (!el) return;
      camera.nudgeZoom(e.deltaY > 0 ? -1 : 1, e.clientY - el.getBoundingClientRect().top);
      invalidate();
      return;
    }
    if (camera.dayPickActive.value || prefersReducedMotion()) return;
    e.preventDefault();
    if (camera.wheelTravel) {
      camera.scrollBy(camera.wheelTravel(e));
      return;
    }
    const delta = wheelDeltaPixels(e, scrollEl.value?.clientHeight ?? 800);
    if (isWheelNotch(e)) {
      // A notch glides on the camera spring, no jump (V3.4 T77 Q7, Q8); a touchpad moves at once.
      scrollCoast.stop();
      camera.scrollBy(delta * WHEEL_NOTCH_TRAVEL);
      return;
    }
    camera.stopScrollAnim();
    scrollCoast.wheel(delta);
  }

  // A requested scroll lands once the page has its new height (V3.4 T77 Q2): set before it, a zoom in near the
  // page's end is cut short and its anchor slips; after it, in the same tick, before the next paint.
  watch(camera.scrollRequestId, () => scrollCoast.stop());
  watch(camera.scrollRequestId, () => applyPendingScroll(), { flush: "post" });
  watch(camera.zoomPercent, () => invalidate());
  watch(camera.dayPickActive, () => invalidate());
  watch(camera.axisChromeVisible, (visible, wasVisible) => {
    invalidate();
    // Reveal as soon as exit zoom hits the restored rate.
    if (visible && wasVisible === false) startAxisLoadIn();
  });
  watch(camera.contentHeight, () => invalidate());
  watch(camera.viewportHeight, () => {
    invalidate();
    requestAnimationFrame(() => applyPendingScroll());
  });
  watch(opts.selectedId, () => {
    void endSession(); // the selection left the row: its held moves save (V3.4 T68 rule 4)
    invalidate();
  });
  // The picker closes when the selection leaves its station, or a drag or a draw begins (Q98).
  watch(
    () => {
      const s = selectedStation();
      return `${s?.id}:${s?.station}:${!!(manip.value?.moved || preview.value)}`;
    },
    () => {
      const p = joinPicker.value;
      const s = selectedStation();
      if (p && (manip.value?.moved || preview.value || s?.id !== p.id || s.station !== p.station)) closeJoinPicker();
    },
  );

  watch(opts.createMethod, () => {
    if (precision.value.phase !== "idle") abortPrecision();
    invalidate();
  });

  // ── Mount ──────────────────────────────────────────────────────────────────

  /** onMounted: size, observe and listen. */
  function attach() {
    const el = scrollEl.value;
    if (!el) return;
    camera.setViewportHeight(el.clientHeight);
    resizeObserver = new ResizeObserver(() => {
      camera.setViewportHeight(el.clientHeight);
      invalidate();
    });
    resizeObserver.observe(el);
    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onCanvasPointerDown);
    el.addEventListener("pointermove", onCanvasPointerMove);
    el.addEventListener("pointerup", onPointerUp);
    el.addEventListener("pointercancel", onPointerCancel);
    el.addEventListener("pointerleave", onCanvasPointerLeave);
    el.addEventListener("dblclick", onDoubleClick);
    window.addEventListener("keydown", onKeydown, true);
  }

  function startLoop() {
    rafId = requestAnimationFrame(loop);
    registerCreateAbort(abortIncompleteCreate);
  }

  /** Next frame: apply the camera's scroll, then (double rAF, like the day rail) play the load-in. */
  function reveal(beforePaint?: () => void) {
    requestAnimationFrame(() => {
      if (!alive) return;
      applyPendingScroll();
      beforePaint?.();
      invalidate();
      requestAnimationFrame(() => {
        if (alive) startAxisLoadIn();
      });
    });
  }

  onUnmounted(() => {
    alive = false;
    registerCreateAbort(null);
    cancelAnimationFrame(rafId);
    stopEdgeScroll();
    motion.clearSprings();
    const el = scrollEl.value;
    if (el) {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onCanvasPointerDown);
      scrollCoast.dispose();
      el.removeEventListener("pointermove", onCanvasPointerMove);
      el.removeEventListener("pointerup", onPointerUp);
      el.removeEventListener("pointercancel", onPointerCancel);
      el.removeEventListener("pointerleave", onCanvasPointerLeave);
      el.removeEventListener("dblclick", onDoubleClick);
    }
    window.removeEventListener("keydown", onKeydown, true);
    resizeObserver?.disconnect();
    opts.precisionBusy.value = false;
  });

  /**
   * This frame's span for a row held, dropped and settling, or growing (chronological, as shown);
   * null when it rests on its stored span.
   */
  function movingSpan(id: number): { startAbs: number; endAbs: number } | null {
    if (manip.value?.id !== id && !inGroupDrag(id) && !motion.coords.isMoving(id) && !pendingSpans.has(id)) return null;
    const shown = shownOf(id);
    return shown ? { startAbs: shown.startAbs, endAbs: shown.endAbs } : null;
  }

  return {
    manip,
    listGaps,
    fillGap,
    hoverHit,
    movingSpan,
    syncRows,
    forgetRows,
    rowsPresence,
    movingIds: () => [...new Set([...motion.coords.movingIds(), ...pendingSpans.keys()])],
    displayedX,
    selectedStation,
    menus: stationMenus.view,
    menuPointer,
    runStyle,
    setPreview,
    stylePreview,
    joinBubble,
    joinTick,
    joinCancel: closeJoinPicker,
    menuAct,
    menuPick,
    onStationKey,
    abortIncompleteCreate,
    invalidate,
    packedLane,
    attach,
    startLoop,
    reveal,
    isAlive: () => alive,
  };
}
