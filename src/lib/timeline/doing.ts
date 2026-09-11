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

/** Concrete end instant for paint / duration. `"open"` → now. */
export function resolveEndAt(end_at: string, now: Date = new Date()): string {
  return isDoingEnd(end_at) ? now.toISOString() : end_at;
}
