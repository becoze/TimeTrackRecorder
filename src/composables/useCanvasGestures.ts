import { ref, type Ref } from "vue";
import {
  AXIS_WIDTH,
  DOT_DRAG_PX,
  EDGE_SCROLL_PX,
  EDGE_SCROLL_SPEED,
} from "../lib/timeline/canvasKit/metrics";
import { clampGhostSpineX } from "../lib/timeline/canvasKit/laneGeometry";
import { finishDrawSpan, manipModeFromZone } from "../lib/timeline/canvasKit/finishSpan";
import { applyManipPreview } from "../lib/timeline/canvasKit/manipPreview";
import type {
  Clock,
  DrawPreview,
  HitResult,
  KitHitZone,
  ManipState,
  PersistReason,
  PointerOrigin,
  PrecisionState,
} from "../lib/timeline/canvasKit/types";
import type { CreateMethod } from "./useCreateMethod";

export type GestureHost = {
  clock: Clock;
  createMethod: Ref<CreateMethod>;
  precisionBusy: Ref<boolean>;
  getScrollEl: () => HTMLElement | null;
  hitTest: (contentX: number, contentY: number) => HitResult | { id: number; zone: "menu" } | null;
  getSpan: (
    id: number,
  ) => {
    startAbs: number;
    endAbs: number;
    originLane: number;
    keepDoing?: boolean;
  } | null;
  /** Home: drop another AO's in-flight Y settle before grab. */
  onBeginManip?: (id: number) => void;
  /** Home: keep lane springs ticking while the preview moves. */
  onManipPreview?: () => void;
  /** Home: drop Y settle without persisting (pointer cancel). */
  onCancel?: () => void;
  persist: (
    startAbs: number,
    endAbs: number,
    reason: PersistReason,
    /** A new row's two points' X, `startAbs`'s then `endAbs`'s, for its stations' columns (V3.4 T62, T73). */
    xs: { fromX: number; toX: number },
  ) => Promise<{ id: number } | void>;
  onInvalidate: () => void;
  /** A press on an activity, with the zone it hit (a station, the body), V3.4 T65 Q2. */
  onSelect: (id: number, zone: KitHitZone | "menu") => void;
  onEmptyDown: () => void;
  /** Sandbox spacer above 0h: no draw / precision. */
  rejectCreateAt?: (contentY: number) => boolean;
  /** A new row was saved (the sandbox selects it). */
  onCreated?: (id: number) => void;
  onCommitManip: (manip: ManipState) => Promise<void>;
  /** Return true if Home handled (the selected activity's mini menu button). */
  onSpecialHit?: (id: number, zone: string) => boolean;
  /** Click-without-drag on end/dot. Return true if Home handled. */
  onPendingEndClick?: (id: number, zone: KitHitZone) => Promise<boolean>;
  /** Doing open end, or a locked plan member: do not start resize-end. */
  blockEndDrag?: (id: number) => boolean;
  /** Locked plan member: do not start resize-start. */
  blockStartDrag?: (id: number) => boolean;
  /** A plan member's station (V3.4 T65 Q26): its drag moves the column only, never the time. */
  lockStationTime?: (id: number) => boolean;
  setHoverCursor: (zone: string | null) => void;
  /** After the session mutates scrollTop (edge auto-scroll). */
  onEdgeScroll?: () => void;
  /** A Sort preview is on (V3.4 T67 Q23, CP-37): a press only selects; no drag, draw or create. */
  viewOnly?: () => boolean;
};

function contentPoint(
  el: HTMLElement,
  clientX: number,
  clientY: number,
) {
  const rect = el.getBoundingClientRect();
  return {
    x: clientX - rect.left,
    y: clientY - rect.top + el.scrollTop,
    viewY: clientY - rect.top,
  };
}

export function useCanvasGestures(host: GestureHost) {
  const pointerOrigin = ref<PointerOrigin | null>(null);
  const preview = ref<DrawPreview | null>(null);
  const manip = ref<ManipState | null>(null);
  const hoverHit = ref<HitResult | { id: number; zone: "menu" } | null>(null);
  const precision = ref<PrecisionState>({
    phase: "idle",
    startAbs: null,
    ghostAbs: null,
    startSpineX: null,
  });
  const ghostPointerContentX = ref<number | null>(null);

  let lastPointerClientY = 0;
  let lastPointerClientX = 0;
  let edgeScrollRaf = 0;

  function syncPrecisionBusy() {
    host.precisionBusy.value = precision.value.phase !== "idle";
  }

  function stopEdgeScroll() {
    if (edgeScrollRaf) {
      cancelAnimationFrame(edgeScrollRaf);
      edgeScrollRaf = 0;
    }
  }

  function isGestureScrolling(): boolean {
    const o = pointerOrigin.value;
    return (
      !!o?.drawing ||
      !!o?.precisionHold ||
      !!o?.manipulating ||
      precision.value.phase === "holding_start" ||
      precision.value.phase === "holding_end"
    );
  }

  function abortPrecision() {
    precision.value = {
      phase: "idle",
      startAbs: null,
      ghostAbs: null,
      startSpineX: null,
    };
    ghostPointerContentX.value = null;
    syncPrecisionBusy();
    stopEdgeScroll();
    host.getScrollEl()?.classList.remove("is-drawing");
    host.onInvalidate();
  }

  function abortIncompleteCreate(): boolean {
    let handled = false;
    if (precision.value.phase !== "idle") {
      abortPrecision();
      handled = true;
    }
    const o = pointerOrigin.value;
    if (o && (o.drawing || o.precisionHold)) {
      pointerOrigin.value = null;
      preview.value = null;
      stopEdgeScroll();
      host.getScrollEl()?.classList.remove("is-drawing");
      host.setHoverCursor(null);
      handled = true;
      host.onInvalidate();
    }
    return handled;
  }

  function updateDrawPreviewFromClient(clientX: number, clientY: number) {
    const o = pointerOrigin.value;
    const el = host.getScrollEl();
    if (!o?.drawing || !el) return;
    const pt = contentPoint(el, clientX, clientY);
    ghostPointerContentX.value = pt.x;
    preview.value = {
      startAbs: o.absMinutes,
      endAbs: host.clock.clamp(host.clock.absAtY(pt.y)),
      spineX: clampGhostSpineX(pt.x, el.clientWidth),
      fromX: clampGhostSpineX(o.contentX, el.clientWidth),
    };
  }

  function updatePrecisionGhostFromClient(clientX: number, clientY: number) {
    const o = pointerOrigin.value;
    const el = host.getScrollEl();
    if (!o?.precisionHold || !el) return;
    const pt = contentPoint(el, clientX, clientY);
    ghostPointerContentX.value = pt.x;
    precision.value.ghostAbs = host.clock.snap(
      host.clock.clamp(host.clock.absAtY(pt.y)),
    );
  }

  function updateManipFromClient(clientX: number, clientY: number) {
    const m = manip.value;
    const o = pointerOrigin.value;
    const el = host.getScrollEl();
    if (!m || !o?.manipulating || !el) return;
    const pt = contentPoint(el, clientX, clientY);
    const cur = host.clock.clamp(host.clock.absAtY(pt.y));
    applyManipPreview(
      m,
      host.clock,
      cur,
      pt.x,
      clientX,
      o.clientX,
      o.clientY,
      clientY,
      el.clientWidth,
    );
    host.onManipPreview?.();
  }

  function beginManip(aoId: number, zone: KitHitZone, pointerAbs: number) {
    host.onBeginManip?.(aoId);
    const span = host.getSpan(aoId);
    if (!span) return;
    const isDot = Math.abs(span.endAbs - span.startAbs) < 0.01;
    const mode = manipModeFromZone(zone, isDot);
    manip.value = {
      id: aoId,
      mode,
      keepDoing: !!span.keepDoing,
      timeLocked: (mode === "resize-start" || mode === "resize-end") && !!host.lockStationTime?.(aoId),
      originStartAbs: span.startAbs,
      originEndAbs: span.endAbs,
      pointerOriginAbs: pointerAbs,
      previewStartAbs: span.startAbs,
      previewEndAbs: span.endAbs,
      originLane: span.originLane,
      previewLane: span.originLane,
      previewSpineX: null,
      moved: false,
      laneMoved: false,
    };
  }

  function tickEdgeScroll() {
    edgeScrollRaf = 0;
    const el = host.getScrollEl();
    if (!isGestureScrolling() || !el) return;
    const rect = el.getBoundingClientRect();
    const viewY = lastPointerClientY - rect.top;
    let dy = 0;
    if (viewY < EDGE_SCROLL_PX) {
      dy = -EDGE_SCROLL_SPEED * (1 - viewY / EDGE_SCROLL_PX);
    } else if (viewY > el.clientHeight - EDGE_SCROLL_PX) {
      const t = (viewY - (el.clientHeight - EDGE_SCROLL_PX)) / EDGE_SCROLL_PX;
      dy = EDGE_SCROLL_SPEED * Math.min(1, Math.max(0, t));
    }
    if (dy !== 0) {
      el.scrollTop = Math.max(
        0,
        Math.min(el.scrollHeight - el.clientHeight, el.scrollTop + dy),
      );
      host.onEdgeScroll?.();
      if (pointerOrigin.value?.drawing) {
        updateDrawPreviewFromClient(lastPointerClientX, lastPointerClientY);
      } else if (pointerOrigin.value?.precisionHold) {
        updatePrecisionGhostFromClient(lastPointerClientX, lastPointerClientY);
      } else if (pointerOrigin.value?.manipulating) {
        updateManipFromClient(lastPointerClientX, lastPointerClientY);
      }
      host.onInvalidate();
    }
    edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
  }

  async function finishDraw(origin: PointerOrigin, clientX: number, clientY: number) {
    const el = host.getScrollEl();
    const pt = el ? contentPoint(el, clientX, clientY) : null;
    const endRaw = pt
      ? host.clock.clamp(host.clock.absAtY(pt.y))
      : origin.absMinutes;
    const width = el?.clientWidth ?? 800;
    const xs = { fromX: clampGhostSpineX(origin.contentX, width), toX: clampGhostSpineX(pt?.x ?? origin.contentX, width) };
    const span = finishDrawSpan(
      origin.absMinutes,
      endRaw,
      clientX - origin.clientX,
      clientY - origin.clientY,
      host.clock,
    );
    try {
      const created = await host.persist(span.startAbs, span.endAbs, "create", xs);
      if (created) host.onCreated?.(created.id);
    } catch (err) {
      console.error("Draw create failed", err);
    }
    preview.value = null; // kept through the write, so nothing blanks before the new row enters (V3.4 T73 Q10, Q15)
    ghostPointerContentX.value = null;
    host.onInvalidate();
  }

  async function finishPrecisionHold(
    origin: PointerOrigin,
    clientX: number,
    clientY: number,
  ) {
    const el = host.getScrollEl();
    const pt = el ? contentPoint(el, clientX, clientY) : null;
    const raw = pt
      ? host.clock.clamp(host.clock.absAtY(pt.y))
      : (precision.value.ghostAbs ?? origin.absMinutes);
    const snapped = host.clock.snap(raw);
    const spineX = clampGhostSpineX(
      pt?.x ?? origin.contentX,
      el?.clientWidth ?? 800,
    );

    if (precision.value.phase === "holding_start") {
      precision.value = {
        phase: "start_committed",
        startAbs: snapped,
        ghostAbs: snapped, // the Line grows from here as the pointer hovers (V3.4 T73 Q12)
        startSpineX: spineX,
      };
      syncPrecisionBusy();
      host.onInvalidate();
      return;
    }

    if (precision.value.phase === "holding_end" && precision.value.startAbs != null) {
      const startAbs = precision.value.startAbs;
      const fromX = precision.value.startSpineX ?? spineX; // each click's column is its station's (V3.4 T73)
      try {
        const created = await host.persist(startAbs, snapped, "create", { fromX, toX: spineX });
        if (created) host.onCreated?.(created.id);
      } catch (err) {
        console.error("Precision create failed", err);
      }
      abortPrecision(); // the ghost kept through the write, so nothing blanks before the new row enters (V3.4 T73 Q10, Q15)
    }
  }

  /** A new gesture's origin: where it began, what it hit, and which kind it is. */
  function newOrigin(
    e: PointerEvent,
    pt: { x: number; y: number },
    absMinutes: number,
    kind: Pick<PointerOrigin, "hitId" | "hitZone" | "drawing" | "precisionHold" | "manipulating" | "pendingEndClick">,
  ): PointerOrigin {
    return {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      contentX: pt.x,
      contentY: pt.y,
      absMinutes,
      ...kind,
    };
  }

  /** Start tracking a gesture: keep its origin and the pointer, capture it, mark the canvas busy. */
  function holdPointer(el: HTMLElement, e: PointerEvent, origin: PointerOrigin) {
    pointerOrigin.value = origin;
    lastPointerClientY = e.clientY;
    lastPointerClientX = e.clientX;
    el.setPointerCapture(e.pointerId);
    el.classList.add("is-drawing");
  }

  /** Press on an activity: select it; the mini menu acts at once, a body / start drag begins, an end or Dot waits for a click or drag. */
  function downOnHit(
    e: PointerEvent,
    el: HTMLElement,
    pt: { x: number; y: number },
    absMinutes: number,
    hit: HitResult | { id: number; zone: "menu" },
  ) {
    if (precision.value.phase !== "idle") abortPrecision();
    host.onSelect(hit.id, hit.zone);
    if (hit.zone === "menu") {
      host.onSpecialHit?.(hit.id, "menu");
      host.onInvalidate();
      return;
    }
    const zone = hit.zone as KitHitZone;
    const pendingEnd = zone === "endpoint-end" || zone === "dot";
    if (!pendingEnd) {
      beginManip(hit.id, zone, absMinutes);
    }
    holdPointer(
      el,
      e,
      newOrigin(e, pt, absMinutes, {
        hitId: hit.id,
        hitZone: zone,
        drawing: false,
        precisionHold: false,
        manipulating: !pendingEnd,
        pendingEndClick: pendingEnd,
      }),
    );
    host.setHoverCursor(zone);
    edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
    host.onInvalidate();
  }

  /** Precision on empty space: hold the start, or (start placed) hold the end; ignored while holding. */
  function downPrecision(e: PointerEvent, el: HTMLElement, pt: { x: number; y: number }, absMinutes: number) {
    const phase = precision.value.phase;
    if (phase !== "idle" && phase !== "start_committed") return;
    if (phase === "idle") {
      precision.value = {
        phase: "holding_start",
        startAbs: null,
        ghostAbs: host.clock.snap(absMinutes),
        startSpineX: null,
      };
    } else {
      precision.value.phase = "holding_end";
      precision.value.ghostAbs = host.clock.snap(absMinutes);
    }
    syncPrecisionBusy();
    ghostPointerContentX.value = pt.x;
    holdPointer(
      el,
      e,
      newOrigin(e, pt, absMinutes, {
        hitId: null,
        hitZone: null,
        drawing: false,
        precisionHold: true,
        manipulating: false,
        pendingEndClick: false,
      }),
    );
    edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
    host.onInvalidate();
  }

  /** Draw on empty space: a ghost from here that follows the pointer. */
  function downDraw(e: PointerEvent, el: HTMLElement, pt: { x: number; y: number }, absMinutes: number) {
    if (precision.value.phase !== "idle") abortPrecision();
    holdPointer(
      el,
      e,
      newOrigin(e, pt, absMinutes, {
        hitId: null,
        hitZone: null,
        drawing: true,
        precisionHold: false,
        manipulating: false,
        pendingEndClick: false,
      }),
    );
    ghostPointerContentX.value = pt.x;
    preview.value = {
      startAbs: absMinutes,
      endAbs: absMinutes,
      spineX: clampGhostSpineX(pt.x, el.clientWidth),
      fromX: clampGhostSpineX(pt.x, el.clientWidth),
    };
    edgeScrollRaf = requestAnimationFrame(tickEdgeScroll);
    host.onInvalidate();
  }

  function onPointerDown(e: PointerEvent) {
    if (e.button !== 0) return;
    const el = host.getScrollEl();
    if (!el) return;
    const pt = contentPoint(el, e.clientX, e.clientY);

    if (pt.x < AXIS_WIDTH) {
      if (precision.value.phase !== "idle") abortPrecision();
      return;
    }

    const absMinutes = host.clock.clamp(host.clock.absAtY(pt.y));
    const hit = host.hitTest(pt.x, pt.y);
    if (host.viewOnly?.()) {
      if (hit) host.onSelect(hit.id, hit.zone);
      else host.onEmptyDown();
      return;
    }
    if (hit != null) {
      downOnHit(e, el, pt, absMinutes, hit);
      return;
    }

    host.onEmptyDown();
    hoverHit.value = null;
    if (host.rejectCreateAt?.(pt.y)) {
      host.onInvalidate();
      return;
    }
    if (host.createMethod.value === "precision") {
      downPrecision(e, el, pt, absMinutes);
      return;
    }
    downDraw(e, el, pt, absMinutes);
  }

  /** A press on an end or Dot that moved past the threshold becomes a drag, unless that end is locked. */
  function promotePendingEnd(o: PointerOrigin, e: PointerEvent) {
    const { hitId, hitZone } = o;
    if (Math.hypot(e.clientX - o.clientX, e.clientY - o.clientY) <= DOT_DRAG_PX) return;
    if (hitId != null && hitZone && !endLocked(hitId, hitZone)) {
      beginManip(hitId, hitZone, o.absMinutes);
      o.manipulating = true;
      o.pendingEndClick = false;
      updateManipFromClient(e.clientX, e.clientY);
      host.onInvalidate();
    }
  }

  /** A Doing's open end or a locked plan member's end can't be dragged. */
  function endLocked(id: number, zone: KitHitZone): boolean {
    return (
      (zone === "endpoint-end" && !!host.blockEndDrag?.(id)) ||
      (zone === "endpoint-start" && !!host.blockStartDrag?.(id))
    );
  }

  /** Follow the gesture this pointer started. */
  function followGesture(o: PointerOrigin, e: PointerEvent) {
    lastPointerClientY = e.clientY;
    lastPointerClientX = e.clientX;
    if (o.drawing) {
      updateDrawPreviewFromClient(e.clientX, e.clientY);
      host.onInvalidate();
    } else if (o.precisionHold) {
      updatePrecisionGhostFromClient(e.clientX, e.clientY);
      host.onInvalidate();
    } else if (o.manipulating) {
      updateManipFromClient(e.clientX, e.clientY);
      host.setHoverCursor(o.hitZone);
      host.onInvalidate();
    } else if (o.pendingEndClick) {
      promotePendingEnd(o, e);
    }
  }

  /** No gesture: track what's under the pointer (nothing over the axis). */
  function hoverAt(e: PointerEvent) {
    const el = host.getScrollEl();
    if (!el) return;
    const pt = contentPoint(el, e.clientX, e.clientY);
    if (pt.x < AXIS_WIDTH) {
      if (hoverHit.value) {
        hoverHit.value = null;
        host.setHoverCursor(null);
        host.onInvalidate();
      }
      return;
    }
    const hit = host.hitTest(pt.x, pt.y);
    const changed =
      hit?.id !== hoverHit.value?.id || hit?.zone !== hoverHit.value?.zone;
    if (changed) {
      hoverHit.value = hit;
      host.setHoverCursor(host.viewOnly?.() ? null : (hit?.zone ?? null)); // nothing to grab in a preview (T67 CHK-3)
      host.onInvalidate();
    }
  }

  function onPointerMove(e: PointerEvent) {
    const o = pointerOrigin.value;
    if (o && e.pointerId === o.pointerId) {
      followGesture(o, e);
      return;
    }
    if (o) return;
    if (precision.value.phase === "idle") hoverAt(e);
    else if (precision.value.phase === "start_committed") hoverPrecisionEnd(e);
  }

  /** Between precision's clicks the ghost's end follows the pointer (V3.4 T73 Q12). */
  function hoverPrecisionEnd(e: PointerEvent) {
    const el = host.getScrollEl();
    if (!el) return;
    const pt = contentPoint(el, e.clientX, e.clientY);
    ghostPointerContentX.value = pt.x;
    precision.value.ghostAbs = host.clock.snap(host.clock.clamp(host.clock.absAtY(pt.y)));
    host.onInvalidate();
  }

  async function onPointerUp(e: PointerEvent) {
    const o = pointerOrigin.value;
    if (!o || e.pointerId !== o.pointerId) return;
    pointerOrigin.value = null;
    stopEdgeScroll();
    host.getScrollEl()?.classList.remove("is-drawing");

    if (o.drawing) {
      await finishDraw(o, e.clientX, e.clientY);
      host.setHoverCursor(null);
      return;
    }
    if (o.precisionHold) {
      await finishPrecisionHold(o, e.clientX, e.clientY);
      host.setHoverCursor(null);
      return;
    }
    if (o.manipulating) {
      const m = manip.value;
      if (m) await host.onCommitManip(m);
      manip.value = null;
      const el = host.getScrollEl();
      const pt = el ? contentPoint(el, e.clientX, e.clientY) : null;
      hoverHit.value = pt ? host.hitTest(pt.x, pt.y) : null;
      host.setHoverCursor(hoverHit.value?.zone ?? null);
      host.onInvalidate();
      return;
    }
    if (o.pendingEndClick && o.hitId != null && o.hitZone) {
      const dx = e.clientX - o.clientX;
      const dy = e.clientY - o.clientY;
      if (Math.hypot(dx, dy) <= DOT_DRAG_PX) {
        await host.onPendingEndClick?.(o.hitId, o.hitZone);
      }
      host.onInvalidate();
    }
  }

  function onPointerCancel(e: PointerEvent) {
    const o = pointerOrigin.value;
    if (!o || e.pointerId !== o.pointerId) return;
    const wasPrecision = o.precisionHold;
    pointerOrigin.value = null;
    preview.value = null;
    manip.value = null;
    stopEdgeScroll();
    host.getScrollEl()?.classList.remove("is-drawing");
    if (wasPrecision) abortPrecision();
    host.onCancel?.();
    host.setHoverCursor(null);
    host.onInvalidate();
  }

  function onPointerLeave() {
    if (pointerOrigin.value) return;
    if (!hoverHit.value) return;
    hoverHit.value = null;
    host.setHoverCursor(null);
    host.onInvalidate();
  }

  /** Esc on a canvas: abort a Precision placement in progress (window keydown, capture). */
  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Escape") return;
    if (precision.value.phase === "idle") return;
    e.preventDefault();
    e.stopPropagation();
    abortPrecision();
  }

  return {
    pointerOrigin,
    preview,
    manip,
    hoverHit,
    precision,
    ghostPointerContentX,
    abortPrecision,
    abortIncompleteCreate,
    beginManip,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onPointerLeave,
    stopEdgeScroll,
    onKeydown,
  };
}
