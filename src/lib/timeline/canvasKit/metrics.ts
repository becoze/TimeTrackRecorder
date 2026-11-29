/** Extra space axis → lane 0 so play chrome stays in the AO pane. */
export const AXIS_WIDTH = 68;
export const BLOCK_INSET = 10;
export const LANE0_GUTTER = 18;
/** Compact column width for overlapping AOs (packed left). */
export const LANE_COL_W = 56;
/** Gap between packed columns. */
export const LANE_GAP = 8;
/** Station ring outer radius (metro hollow-dot style). */
export const DOT_RADIUS = 8;
/** Half the Doing end's width and length: the list mark's arrowhead ×2 (V3.2 T51 Q2), then 30% larger (T51 update U1): 13. */
export const DOING_HEAD_R = DOT_RADIUS * 1.25 * 1.3;
/** Corner radius as a fraction of the play / pause size (soft, still four-sided). */
export const ROUND_CORNER_FRAC = 0.28;
/** Horizontal offset of the AO spine (line + endpoint discs) within a lane. */
export const SPINE_X = 14;
/** Stroke width for timed (line) AOs — metro rail thickness. */
export const LINE_STROKE_W = 10;
/** A column's slot step (V3.4 T69): Lines side by side touch, a half-pixel overlap hiding the seam. */
export const SLOT_PX = LINE_STROKE_W - 0.5;
/** Hollow ring stroke for single-colour stations. */
export const RING_STROKE_W = 3.5;
/** Halftone grid step (px) for junction discs. */
export const HALFTONE_STEP = 2.5;
/** Max pointer travel (px) for click → dot instead of line. */
export const DOT_DRAG_PX = 6;
export const EDGE_SCROLL_PX = 48;
export const EDGE_SCROLL_SPEED = 14;
