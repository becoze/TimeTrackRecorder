import { DOT_DRAG_PX } from "./metrics";
import type { Clock } from "./types";

/** 6px click → Dot (equal snapped abs). Else Line from origin to end. */
export function finishDrawSpan(
  originAbs: number,
  endAbs: number,
  clientDx: number,
  clientDy: number,
  clock: Clock,
): { startAbs: number; endAbs: number } {
  const startAbs = clock.snap(originAbs);
  const dist = Math.hypot(clientDx, clientDy);
  if (dist <= DOT_DRAG_PX) return { startAbs, endAbs: startAbs };
  const end = clock.snap(endAbs);
  return { startAbs, endAbs: end };
}

export function manipModeFromZone(
  zone: string,
  isDot: boolean,
): "move" | "resize-start" | "resize-end" | "dot" {
  if (zone === "endpoint-start" || zone === "expand-start") return "resize-start";
  if (zone === "endpoint-end" || zone === "expand-end") return "resize-end";
  if (zone === "dot" || isDot) return "dot";
  return "move";
}
