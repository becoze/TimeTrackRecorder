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

export type SoftJoinResult = {
  span: { startAbs: number; endAbs: number };
  /** The same station that pulled the span names the Join in history (V3.4 T63 Q24). */
  partnerId: number | null;
};

/**
 * Soft-join pull + a snap to `step` minutes (the zoom's unit, T60). `spans` are minutes relative
 * to `joinDayStartAbs` (Home: that midnight; sandbox: 0).
 */
export function applySoftJoinSnap(
  m: ManipState,
  joinDayStartAbs: number,
  spans: JunctionSpanInput[],
  step: number,
  soft: SoftJoinContext | null = softJoinContextFromManip(m),
): SoftJoinResult {
  const snap = soft ? findJoinSnapTarget(spans, soft) : null;
  const raw = snap
    ? pullOntoPartner(m.mode, snap.applyTo, joinDayStartAbs + snap.snapTo, m.previewStartAbs, m.previewEndAbs)
    : { startAbs: m.previewStartAbs, endAbs: m.previewEndAbs };
  const startAbs = snapAbsMinutes(Math.min(raw.startAbs, raw.endAbs), step);
  // A body move keeps the original duration, including fractional minutes.
  const endAbs = m.mode === "move"
    ? startAbs + Math.abs(raw.endAbs - raw.startAbs)
    : snapAbsMinutes(Math.max(raw.startAbs, raw.endAbs), step);
  return { span: { startAbs, endAbs }, partnerId: snap?.partnerId ?? null };
}
