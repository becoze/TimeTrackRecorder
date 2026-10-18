import { snapAbsMinutes } from "./canvasKit/clock";
import { GROUP_MAX_ABS_MIN } from "./groupSpan";
import { latestMinutes } from "./groupSummary";

export const GROUP_IMPORT_DURATION_MIN = 30;

/** Next Import stamp start. Fits → after latest end. Else park ending at 168h. */
export function importStampOffset(
  members: { offset_min: number; duration_min: number }[],
): number {
  const start = snapAbsMinutes(latestMinutes(members));
  if (start + GROUP_IMPORT_DURATION_MIN <= GROUP_MAX_ABS_MIN) return start;
  return snapAbsMinutes(GROUP_MAX_ABS_MIN - GROUP_IMPORT_DURATION_MIN);
}
