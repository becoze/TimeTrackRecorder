// Both positions come from the same height, even when the user reverses mid-scroll.
export const CLOCK_MIN_HEIGHT = 96;
export const CLOCK_STACK_HEIGHT = 296;

function progress(height: number, start: number, end: number) {
  const t = Math.max(0, Math.min(1, (start - height) / (start - end)));
  return t * t * (3 - 2 * t);
}

/** Separate horizontally before closing the vertical gap so the date clears the dial. */
export function clockLayout(height: number, still: boolean) {
  const h = Math.max(CLOCK_MIN_HEIGHT, height);
  let pose = h;
  if (still) pose = h < 224 ? CLOCK_MIN_HEIGHT : CLOCK_STACK_HEIGHT;
  return {
    height: h + "px",
    "--across": progress(pose, CLOCK_STACK_HEIGHT, 168),
    "--stack": 1 - progress(pose, 240, CLOCK_MIN_HEIGHT),
  };
}
