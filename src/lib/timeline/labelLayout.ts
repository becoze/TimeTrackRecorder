/**
 * Label overflow into free space (option A): truncate only when another
 * spine / reserved band blocks the topic to the right.
 */

export interface LabelObstacle {
  /** Left edge of the blocking region (usually a spine X). */
  x: number;
  /** Vertical span of the obstacle in content coords. */
  y0: number;
  y1: number;
  /** Owning AO — skipped when measuring for that AO. */
  id: number | string;
}

/**
 * Max paint width for a label starting at `labelX` at vertical band [bandY0, bandY1].
 * Obstacles with overlapping Y and `x > labelX` limit the width.
 */
export function maxLabelWidth(opts: {
  labelX: number;
  bandY0: number;
  bandY1: number;
  canvasRight: number;
  paddingRight?: number;
  obstacles: LabelObstacle[];
  selfId: number | string;
  /** Gap before the next spine/obstacle. */
  gap?: number;
}): number {
  const {
    labelX,
    bandY0,
    bandY1,
    canvasRight,
    paddingRight = 12,
    obstacles,
    selfId,
    gap = 10,
  } = opts;

  let rightLimit = canvasRight - paddingRight;
  for (const o of obstacles) {
    if (o.id === selfId) continue;
    if (o.x <= labelX) continue;
    // Vertical overlap with label band.
    if (o.y1 < bandY0 || o.y0 > bandY1) continue;
    rightLimit = Math.min(rightLimit, o.x - gap);
  }
  return Math.max(0, rightLimit - labelX);
}
