// Boxes that float from a control: a box that grows open from a field (V3.4 T53 E1, moved here for
// T56: the date picker's month, the list picker's rows); a group and a bubble around a button (T57).

/**
 * Where the open box goes: it keeps the field's width and grows `height` down from it, moving up
 * by the returned px only as far as it must to stay inside `area` (its scrolling pane).
 */
export function boxShift(field: { top: number }, area: { top: number; bottom: number }, height: number): number {
  const under = area.bottom - (field.top + height);
  return under < 0 ? Math.max(under, area.top - field.top) : 0;
}

/**
 * Whether a bubble of `height` goes above its button rather than below (T57 Q5, Q6): on the
 * `prefer`red side when it fits inside `area` (its scrolling pane), else the other side when that
 * fits, else the side with more room. `gap` is the space between the button and the bubble.
 */
export function bubbleAbove(
  button: { top: number; bottom: number },
  area: { top: number; bottom: number },
  height: number,
  gap: number,
  prefer: "below" | "above" = "below",
): boolean {
  const below = area.bottom - button.bottom - gap;
  const above = button.top - area.top - gap;
  const first = prefer === "above" ? above : below;
  const second = prefer === "above" ? below : above;
  if (first >= height) return prefer === "above";
  if (second >= height) return prefer !== "above";
  return above > below;
}

/**
 * Where a group of `width` that grows around a button starts, px from the button's left (T57
 * Update Q15): centred on the button, or ending at its right edge (`end`: a neighbour on the right).
 */
export function groupStart(buttonWidth: number, width: number, align: "center" | "end" | "start"): number {
  if (align === "start") return 0;
  return align === "end" ? buttonWidth - width : (buttonWidth - width) / 2;
}

/**
 * A span of `width` starting `start` px from `anchorLeft`, moved just enough to stay `margin` px
 * inside `area` (a narrow area keeps its left edge); returns the new start.
 */
export function keepInside(
  start: number,
  width: number,
  anchorLeft: number,
  area: { left: number; right: number },
  margin: number,
): number {
  const most = area.right - margin - width - anchorLeft;
  const least = area.left + margin - anchorLeft;
  return Math.max(Math.min(start, most), least);
}
