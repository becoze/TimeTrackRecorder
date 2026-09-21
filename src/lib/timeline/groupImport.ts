import { snapAbsMinutes } from "./canvasKit/clock";
import { GROUP_MAX_ABS_MIN } from "./groupSpan";

export const GROUP_IMPORT_DURATION_MIN = 30;

/** Next Import stamp start. Fits → after latest end. Else park ending at 168h. */
export function importStampOffset(
  members: { offset_min: number; duration_min: number }[],
): number {
  let last = 0;
  for (const m of members) {
    last = Math.max(last, m.offset_min + m.duration_min);
  }
  const start = snapAbsMinutes(last);
  if (start + GROUP_IMPORT_DURATION_MIN <= GROUP_MAX_ABS_MIN) return start;
  return snapAbsMinutes(GROUP_MAX_ABS_MIN - GROUP_IMPORT_DURATION_MIN);
}
