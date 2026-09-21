import { MINUTES_PER_DAY } from "./timeMath";

/** Floor length of the group sandbox (workspace, not stored). */
export const GROUP_SPAN_DAYS = 7;
export const GROUP_MAX_ABS_MIN = GROUP_SPAN_DAYS * MINUTES_PER_DAY;
export const GROUP_DAY_NOON = MINUTES_PER_DAY / 2;
/** GroupDayRail ± neighbours; day-pick empty pads on each end of the canvas. */
export const GROUP_DAY_RAIL_RADIUS = 3;
