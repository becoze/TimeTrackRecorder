import {
  findJoinSnapTarget,
  type JunctionSpanInput,
  type SoftJoinContext,
  type SoftJoinMoving,
} from "../junctionLayout";
import { snapAbsMinutes } from "./clock";
import type { ManipState } from "./types";

/** The held drag's soft join; `aim`: the columns a sideways drag aims its stations at (V3.4 T65 Q68). */
export function softJoinContextFromManip(
  m: ManipState | null,
  aim?: SoftJoinContext["aim"],
  aimSlot?: number,
): SoftJoinContext | null {
  if (!m || !m.moved) return null;
  let moving: SoftJoinMoving = "both";
  if (m.mode === "resize-start") moving = "start";
  else if (m.mode === "resize-end") moving = "end";
  return { aoId: m.id, moving, ...(aim ? { aim } : {}), ...(aimSlot == null ? {} : { aimSlot }) };
}

/**
 * Pull the dragged range onto a soft-join partner at `snapAbs`: a move shifts the whole range by
 * the snapped end's distance; a resize sets that end (a Dot moves both) and never crosses the other.
 */
function pullOntoPartner(
  mode: ManipState["mode"],
  applyTo: "start" | "end",
  snapAbs: number,
  startAbs: number,
  endAbs: number,
): { startAbs: number; endAbs: number } {
  if (mode === "move") {
    const delta = snapAbs - (applyTo === "start" ? startAbs : endAbs);
    return { startAbs: startAbs + delta, endAbs: endAbs + delta };
  }
  if (applyTo === "start") {
    if (mode === "dot") return { startAbs: snapAbs, endAbs: snapAbs };
    return { startAbs: snapAbs, endAbs: snapAbs > endAbs ? snapAbs : endAbs };
  }
  if (mode === "dot") return { startAbs: snapAbs, endAbs: snapAbs };
  return { startAbs: snapAbs < startAbs ? snapAbs : startAbs, endAbs: snapAbs };
}

/** The activity a drop's soft join pulls onto, if any (its history step is a Join, V3.4 T63 Q24). */
export function softJoinPartner(m: ManipState, spans: JunctionSpanInput[], aim?: SoftJoinContext["aim"], aimSlot?: number): number | null {
  const soft = softJoinContextFromManip(m, aim, aimSlot);
  return soft ? (findJoinSnapTarget(spans, soft)?.partnerId ?? null) : null;
}

/**
 * Soft-join pull + a snap to `step` minutes (the zoom's unit, T60). `spans` are minutes relative
 * to `joinDayStartAbs` (Home: that midnight; sandbox: 0).
 */
export function applySoftJoinSnap(
  m: ManipState,
  joinDayStartAbs: number,
  spans: JunctionSpanInput[],
  step: number,
  aim?: SoftJoinContext["aim"],
  aimSlot?: number,
): { startAbs: number; endAbs: number } {
  const snapAbs = (abs: number) => snapAbsMinutes(abs, step);
  let raw = { startAbs: m.previewStartAbs, endAbs: m.previewEndAbs };
  const soft = softJoinContextFromManip(m, aim, aimSlot);
  const snap = soft ? findJoinSnapTarget(spans, soft) : null;
  if (snap) {
    raw = pullOntoPartner(m.mode, snap.applyTo, joinDayStartAbs + snap.snapTo, raw.startAbs, raw.endAbs);
  }
  if (m.mode === "move") {
    const duration = Math.abs(raw.endAbs - raw.startAbs);
    const startAbs = snapAbs(Math.min(raw.startAbs, raw.endAbs));
    return { startAbs, endAbs: startAbs + duration };
  }
  return {
    startAbs: Math.min(snapAbs(raw.startAbs), snapAbs(raw.endAbs)),
    endAbs: Math.max(snapAbs(raw.startAbs), snapAbs(raw.endAbs)),
  };
}
