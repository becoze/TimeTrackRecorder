// A box that grows open from a field (V3.4 T53 E1, moved here for T56): the date picker's month and
// the list picker's rows keep the field's width, grow down, and move up only to stay in view.

/**
 * Where the open box goes: it keeps the field's width and grows `height` down from it, moving up
 * by the returned px only as far as it must to stay inside `area` (its scrolling pane).
 */
export function boxShift(field: { top: number }, area: { top: number; bottom: number }, height: number): number {
  const under = area.bottom - (field.top + height);
  return under < 0 ? Math.max(under, area.top - field.top) : 0;
}
