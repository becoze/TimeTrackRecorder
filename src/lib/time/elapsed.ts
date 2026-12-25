export interface Span {
  startMinutes: number;
  endMinutes: number;
}

/** Count each minute once. Keep the caller's rows in display order. */
export function elapsedMinutes(parts: Span[]) {
  let minutes = 0;
  let until = 0;
  for (const { startMinutes, endMinutes } of [...parts].sort((a, b) => a.startMinutes - b.startMinutes)) {
    minutes += Math.max(0, endMinutes - Math.max(startMinutes, until));
    until = Math.max(until, endMinutes);
  }
  return Math.round(minutes);
}
