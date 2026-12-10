/** Doing sentinel stored in `activity_objects.end_at`. */
export const DOING_END = "open";

export function isDoingEnd(end_at: string): boolean {
  return end_at === DOING_END;
}

/** UTC ISO instant (…Z) that Date.parse accepts. */
export function isUtcIsoInstant(value: string): boolean {
  if (typeof value !== "string" || !value.endsWith("Z")) return false;
  const t = Date.parse(value);
  return Number.isFinite(t);
}

export function assertAoEndAt(end_at: string, field: string): void {
  if (isDoingEnd(end_at) || isUtcIsoInstant(end_at)) return;
  throw new Error(`Invalid bundle: ${field} must be a UTC instant or "open"`);
}

export function assertAoStartAt(start_at: string, field: string): void {
  if (isUtcIsoInstant(start_at)) return;
  throw new Error(`Invalid bundle: ${field} must be a UTC instant`);
}

/** Doing paints its end at now, so only an activity that has started can be Doing. */
export function hasStarted(start_at: string, now: Date = new Date()): boolean {
  return Date.parse(start_at) <= now.getTime();
}

/**
 * The one Doing rule (QA-N19): only an activity that has started and isn't in a plan can start
 * Doing. The store enforces it; the canvas menu and the editor's switch show it.
 */
export function canStartDoing(
  ao: { start_at: string },
  opts: { inPlan: boolean; now?: Date },
): boolean {
  return !opts.inPlan && hasStarted(ao.start_at, opts.now);
}

/**
 * A turned Line whose end moves with the clock keeps its bend where it is (V3.4 T62 Q33b, T74 Q18):
 * an empty `turn_min` means "the middle", which would creep down as the Doing grows, so the middle
 * of its start → `endMs` is stored. Nothing for a straight or unplaced Line, or a stored bend.
 */
export function keptBend(
  ao: { start_at: string; start_col: number | null; end_col: number | null; turn_min: number | null },
  endMs: number,
): { turn_min?: number } {
  const turned = ao.start_col != null && ao.end_col != null && ao.start_col !== ao.end_col;
  return turned && ao.turn_min == null ? { turn_min: Math.round((endMs - Date.parse(ao.start_at)) / 120_000) } : {};
}

/** Concrete end instant for paint / duration. `"open"` → now. */
export function resolveEndAt(end_at: string, now: Date = new Date()): string {
  return isDoingEnd(end_at) ? now.toISOString() : end_at;
}
