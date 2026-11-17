// Characterization: pins today's behaviour (V3.3 T31). Zone: Australia/Sydney.
import { describe, expect, test } from "vitest";
import {
  absoluteY,
  addDays,
  clampZoom,
  dateAndMinutesAtY,
  dayHeightPx,
  daysBetween,
  formatHourLabel,
  formatLocalDate,
  formatMinutesToTime,
  hourHeightPx,
  hourLabelStep,
  minutesOfDay,
  parseLocalDate,
  parseTimeToMinutes,
  showHalfHourTicks,
  snapMinutes,
  snapProgressToHour,
  snapStepFor,
  yWithinDay,
} from "../../../src/lib/timeline/timeMath";

describe("zoom and heights", () => {
  test("clampZoom steps to 5 and clamps to 5..200 (or a custom max) (T60)", () => {
    expect(clampZoom(102)).toBe(100);
    expect(clampZoom(103)).toBe(105);
    expect(clampZoom(2)).toBe(5);
    expect(clampZoom(999)).toBe(200);
    expect(clampZoom(999, 300)).toBe(300);
  });

  test("a day is 6 viewports tall at 100% (T60; was 3); hours are a 24th", () => {
    expect(dayHeightPx(100, 800)).toBe(4800);
    expect(dayHeightPx(50, 800)).toBe(2400);
    expect(dayHeightPx(100, 0)).toBe(6); // viewport floor of 1px
    expect(hourHeightPx(100, 800)).toBe(200);
  });

  test("the canvas snap unit is 1 minute from 1.5 px a minute (90 px an hour), else 5 (T60)", () => {
    expect([200, 90, 89.9, 10].map(snapStepFor)).toEqual([1, 1, 5, 5]);
  });

  test("axis label density follows pixels per hour", () => {
    expect([10, 16, 21, 22, 27, 28, 100].map(hourLabelStep)).toEqual([6, 3, 3, 2, 2, 1, 1]);
    expect(showHalfHourTicks(39.9)).toBe(false);
    expect(showHalfHourTicks(40)).toBe(true);
  });
});

describe("local dates", () => {
  test("format / parse round-trip", () => {
    expect(formatLocalDate(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
    expect(formatLocalDate(parseLocalDate("2026-10-12"))).toBe("2026-10-12");
  });

  test("addDays crosses months, years and both DST changes", () => {
    expect(addDays("2026-01-31", 1)).toBe("2026-02-01");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-04-04", 1)).toBe("2026-04-05"); // DST ends 5 Apr 2026
    expect(addDays("2026-10-03", 1)).toBe("2026-10-04"); // DST starts 4 Oct 2026
    expect(addDays("2026-10-04", -1)).toBe("2026-10-03");
  });

  test("daysBetween rounds over 23h / 25h DST days", () => {
    expect(daysBetween("2026-04-04", "2026-04-06")).toBe(2);
    expect(daysBetween("2026-10-03", "2026-10-05")).toBe(2);
    expect(daysBetween("2026-10-05", "2026-10-03")).toBe(-2);
  });

  test("minutesOfDay includes seconds as a fraction", () => {
    expect(minutesOfDay(new Date(2026, 0, 1, 13, 30, 30))).toBe(810.5);
  });
});

describe("time strings and snapping", () => {
  test("parseTimeToMinutes accepts HH:MM and HH:MM:SS", () => {
    expect(parseTimeToMinutes("07:45")).toBe(465);
    expect(parseTimeToMinutes("07:45:30")).toBe(465.5);
    expect(parseTimeToMinutes("24:00")).toBe(1440);
  });

  test("formatMinutesToTime rounds, clamps and allows 24:00", () => {
    expect(formatMinutesToTime(0)).toBe("00:00");
    expect(formatMinutesToTime(465.4)).toBe("07:45");
    expect(formatMinutesToTime(1440)).toBe("24:00");
    expect(formatMinutesToTime(-5)).toBe("00:00");
    expect(formatMinutesToTime(2000)).toBe("24:00");
    expect(formatHourLabel(7)).toBe("07:00");
  });

  test("snapMinutes uses a 1-minute grid by default (T60), clamped to 0..1440", () => {
    expect(snapMinutes(487.4)).toBe(487);
    expect(snapMinutes(487.5)).toBe(488);
    expect(snapMinutes(-3)).toBe(0);
    expect(snapMinutes(1443)).toBe(1440);
    expect(snapMinutes(487, 5)).toBe(485);
    expect(snapMinutes(50, 15)).toBe(45);
  });

  test("snapProgressToHour centres noon and rolls 24:00 into the next day", () => {
    expect(snapProgressToHour(0)).toEqual({ dayIndex: 0, minutes: 720, progress: 0 });
    expect(snapProgressToHour(0.26)).toEqual({ dayIndex: 0, minutes: 1080, progress: 0.25 });
    // 0.49 centres 23:46 → rounds to 24:00 → next day's midnight
    expect(snapProgressToHour(0.49)).toEqual({ dayIndex: 1, minutes: 0, progress: 0.5 });
    expect(snapProgressToHour(1)).toEqual({ dayIndex: 1, minutes: 720, progress: 1 });
  });
});

describe("y geometry", () => {
  test("yWithinDay clamps minutes to the day", () => {
    expect(yWithinDay(720, 100, 800)).toBe(2400);
    expect(yWithinDay(-10, 100, 800)).toBe(0);
    expect(yWithinDay(2000, 100, 800)).toBe(4800);
  });

  test("absoluteY and dateAndMinutesAtY are inverses", () => {
    const y = absoluteY("2026-10-01", "2026-10-03", 600, 100, 800);
    expect(y).toBe(2 * 4800 + 2000);
    expect(dateAndMinutesAtY("2026-10-01", y, 100, 800)).toEqual({ date: "2026-10-03", minutes: 600 });
    expect(dateAndMinutesAtY("2026-10-01", -2400, 100, 800)).toEqual({ date: "2026-09-30", minutes: 720 });
  });
});
