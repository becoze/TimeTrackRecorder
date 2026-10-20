// Characterization (V3.3 T42 Step 0): what the Home viewport and the sandbox camera do today,
// through their public API. The shared camera core (T42) must keep every number here.
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;
let elapsed = 0;
function runFrames(n = 1) {
  for (let i = 0; i < n; i++) {
    const due = frames;
    frames = new Map();
    elapsed += 16;
    for (const cb of due.values()) cb(performance.now() + elapsed);
  }
}
function runUntilIdle() {
  for (let i = 0; i < 5000 && frames.size > 0; i++) runFrames(1);
}

/** Fresh singletons per test; `reduceMotion` picks the instant or the spring path. */
async function fresh(reduceMotion: boolean) {
  vi.resetModules();
  const spring = await import("../../src/lib/timeline/spring");
  spring.setSettingsReduceMotion(reduceMotion);
  const { useGroupSandboxCamera } = await import("../../src/composables/useGroupSandboxCamera");
  const { useTimelineViewport } = await import("../../src/composables/useTimelineViewport");
  const timeMath = await import("../../src/lib/timeline/timeMath");
  return { group: useGroupSandboxCamera(), home: useTimelineViewport(), timeMath };
}

beforeEach(() => {
  frames = new Map();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    frames.set(nextFrame, cb);
    return nextFrame++;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 8, 15, 10, 30)); // Tue 15 Sep 2026, 10:30 local
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("sandbox camera (relative days, spacer)", () => {
  test("jump to a day centres its noon; zoom keeps the minute under the anchor; zoom caps at 300%", async () => {
    const { group: cam } = await fresh(true);
    cam.resetSession();
    cam.setViewportHeight(1000);
    expect(cam.takePendingScroll()).toBe(0);
    cam.jumpToDay(2); // 300%: a day is 9,000 px below a 500 px spacer
    expect([cam.takePendingScroll(), cam.focusedDay.value, cam.dayBrowseProgress.value]).toEqual([13500, 2, 1]);
    cam.setScrollTop(13500);
    cam.setZoom(100);
    expect(cam.takePendingScroll()).toBe(4500);
    cam.nudgeZoom(50);
    expect(cam.zoomPercent.value).toBe(300);
  });

  test("day-pick: axis hidden, spacer padded, browse clamped to Day 1–7, exit lands on the centre hour", async () => {
    const { group: cam } = await fresh(true);
    cam.resetSession();
    cam.setViewportHeight(1000);
    cam.jumpToDay(1);
    cam.setScrollTop(cam.takePendingScroll() ?? 0);
    cam.enterDayPick(40);
    expect([cam.dayPickActive.value, cam.axisChromeVisible.value, cam.zoomPercent.value, cam.spacerPx.value]).toEqual([
      true,
      false,
      40,
      3600,
    ]);
    cam.nudgeDayBrowse(1.4);
    expect(cam.focusedDay.value).toBe(2);
    cam.nudgeDayBrowse(10);
    expect([cam.dayBrowseProgress.value, cam.focusedDay.value]).toEqual([6, 7]);
    cam.exitDayPickAtCentreHour();
    expect([cam.dayPickActive.value, cam.axisChromeVisible.value, cam.zoomPercent.value, cam.focusedDay.value]).toEqual([
      false,
      true,
      300,
      7,
    ]);
    expect(cam.takePendingScroll()).toBe(58500); // Day 7 noon centred
  });

  test("motion on: day-pick zoom springs down, settle springs to the nearest day, exit restores 300%", async () => {
    const { group: cam } = await fresh(false);
    cam.resetSession();
    cam.setViewportHeight(1000);
    cam.enterDayPick(40);
    runUntilIdle();
    expect(cam.zoomPercent.value).toBe(40);
    cam.nudgeDayBrowse(1.4);
    let rested = false;
    cam.settleDayBrowse(() => (rested = true));
    runUntilIdle();
    expect([rested, cam.dayBrowseProgress.value, cam.focusedDay.value]).toEqual([true, 1, 2]);
    cam.exitDayPick();
    runUntilIdle();
    expect([cam.dayPickActive.value, cam.axisChromeVisible.value, cam.zoomPercent.value]).toEqual([false, true, 300]);
  });

  test("jumping to an absolute minute leaves day-pick and focuses its day", async () => {
    const { group: cam } = await fresh(true);
    cam.resetSession();
    cam.setViewportHeight(1000);
    cam.enterDayPick(40);
    cam.jumpToAbs(3 * 1440 + 60);
    // Pins today's order: the scroll is computed in day-pick geometry (40%, padded spacer)
    // *before* day-pick is left, so it lands near Day 1, not Day 4 01:00 (28000). T42 grill Q9.
    expect([cam.dayPickActive.value, cam.focusedDay.value, cam.takePendingScroll()]).toEqual([false, 4, 6750]);
  });
});

describe("Home viewport (date axis, 801-day strip)", () => {
  test("jump to a date: noon centred, midnight pinned near the top, a far date moves the strip", async () => {
    const { home: vp, timeMath } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.jumpToDate("2026-09-15", 720); // today is day 400 of the strip; 100%: 3,000 px a day
    expect([vp.takePendingScroll(), vp.focusedDate.value]).toEqual([1201000, "2026-09-15"]);
    vp.jumpToDate("2026-09-15", 0);
    expect(vp.takePendingScroll()).toBe(1199920);
    vp.jumpToDate("2029-06-11", 720);
    expect([vp.originDate.value, vp.takePendingScroll()]).toEqual([timeMath.addDays("2029-06-11", -400), 1201000]);
  });

  test("zoom keeps the date and minute under the anchor; zoom caps at 200%", async () => {
    const { home: vp } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.setScrollTop(1201000);
    vp.setZoom(50);
    expect(vp.takePendingScroll()).toBe(600250);
    vp.nudgeZoom(100);
    expect(vp.zoomPercent.value).toBe(200);
  });

  test("day-pick: browsing moves the focused date; exit lands on that date at the centre hour", async () => {
    const { home: vp } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.jumpToDate("2026-09-15", 720);
    vp.setScrollTop(vp.takePendingScroll() ?? 0);
    vp.enterDayPick(40);
    expect([vp.dayPickActive.value, vp.axisChromeVisible.value, vp.zoomPercent.value]).toEqual([true, false, 40]);
    vp.nudgeDayBrowse(2.2);
    expect(vp.focusedDate.value).toBe("2026-09-17");
    vp.exitDayPickAtCentreHour();
    expect([vp.dayPickActive.value, vp.zoomPercent.value, vp.focusedDate.value]).toEqual([false, 100, "2026-09-17"]);
    expect(vp.takePendingScroll()).toBe(1207625); // 17 Sep 17:00 centred
  });

  test("canvas follow: the canvas at now springs to the armed date next frame; one that leaves first does not", async () => {
    const { home: vp } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.armCanvasFollow("2026-09-10", 600);
    vp.noteCanvasAtNow();
    runFrames(1);
    expect([vp.focusedDate.value, vp.takePendingScroll()]).toEqual(["2026-09-10", 1185750]);
    vp.armCanvasFollow("2026-09-12", 600);
    vp.noteCanvasAtNow();
    vp.clearCanvasAtNow();
    runFrames(1);
    expect(vp.takePendingScroll()).toBeNull();
  });

  test("motion on: Now leaves day-pick and springs to now", async () => {
    const { home: vp } = await fresh(false);
    vp.setViewportHeight(1000);
    vp.enterDayPick(40);
    runUntilIdle();
    vp.jumpToNow();
    expect([vp.dayPickActive.value, vp.zoomPercent.value]).toEqual([false, 100]);
    runUntilIdle();
    expect(vp.takePendingScroll()).toBeCloseTo(1200812.5, 0); // 10:30 centred
  });
});
