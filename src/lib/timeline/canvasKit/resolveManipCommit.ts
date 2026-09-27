import {
  findJoinSnapTarget,
  type JunctionSpanInput,
  type SoftJoinContext,
  type SoftJoinMoving,
} from "../junctionLayout";
import { snapAbsMinutes } from "./clock";
import type { ManipState } from "./types";

export function softJoinContextFromManip(
  m: ManipState | null,
): SoftJoinContext | null {
  if (!m || !m.moved) return null;
  let moving: SoftJoinMoving = "both";
  if (m.mode === "resize-start") moving = "start";
  else if (m.mode === "resize-end") moving = "end";
  return { aoId: m.id, moving };
}

/**
 * Soft-join pull + 5-min snap. `spans` are minutes relative to `joinDayStartAbs`
 * (Home: that midnight; sandbox: 0).
 */
export function applySoftJoinSnap(
  m: ManipState,
  joinDayStartAbs: number,
  spans: JunctionSpanInput[],
): { startAbs: number; endAbs: number } {
  let rawStartAbs = m.previewStartAbs;
  let rawEndAbs = m.previewEndAbs;
  const soft = softJoinContextFromManip(m);
  if (soft) {
    const snap = findJoinSnapTarget(spans, soft);
    if (snap) {
      const snapAbs = joinDayStartAbs + snap.snapTo;
      if (m.mode === "move") {
        const from = snap.applyTo === "start" ? rawStartAbs : rawEndAbs;
        const delta = snapAbs - from;
        rawStartAbs += delta;
        rawEndAbs += delta;
      } else if (snap.applyTo === "start") {
        rawStartAbs = snapAbs;
        if (m.mode === "dot") rawEndAbs = snapAbs;
        else if (rawStartAbs > rawEndAbs) rawEndAbs = rawStartAbs;
      } else {
        rawEndAbs = snapAbs;
        if (m.mode === "dot") rawStartAbs = snapAbs;
        else if (rawEndAbs < rawStartAbs) rawStartAbs = rawEndAbs;
      }
    }
  }
  if (m.mode === "move") {
    const duration = Math.abs(rawEndAbs - rawStartAbs);
    const startAbs = snapAbsMinutes(Math.min(rawStartAbs, rawEndAbs));
    return { startAbs, endAbs: startAbs + duration };
  }
  return {
    startAbs: Math.min(snapAbsMinutes(rawStartAbs), snapAbsMinutes(rawEndAbs)),
    endAbs: Math.max(snapAbsMinutes(rawStartAbs), snapAbsMinutes(rawEndAbs)),
  };
}
