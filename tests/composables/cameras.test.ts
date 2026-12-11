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
  test("jump to a day centres its noon; zoom keeps the minute under the anchor; zoom caps at 200%", async () => {
    const { group: cam } = await fresh(true);
    cam.resetSession();
    cam.setViewportHeight(1000);
    expect(cam.takePendingScroll()).toBe(0);
    cam.jumpToDay(2); // 150% (a day is 6 viewports at 100%, V3.4 T60): a day is 9,000 px below a 500 px spacer
    expect([cam.takePendingScroll(), cam.focusedDay.value, cam.dayBrowseProgress.value]).toEqual([13500, 2, 1]);
    cam.setScrollTop(13500);
    cam.setZoom(50);
    expect(cam.takePendingScroll()).toBe(4500);
    cam.nudgeZoom(50);
    expect(cam.zoomPercent.value).toBe(200);
  });

  test("day-pick: axis hidden, spacer padded, browse clamped to Day 1–7, exit lands on the centre hour", async () => {
    const { group: cam } = await fresh(true);
    cam.resetSession();
    cam.setViewportHeight(1000);
    cam.jumpToDay(1);
    cam.setScrollTop(cam.takePendingScroll() ?? 0);
    cam.enterDayPick(20);
    expect([cam.dayPickActive.value, cam.axisChromeVisible.value, cam.zoomPercent.value, cam.spacerPx.value]).toEqual([
      true,
      false,
      20,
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
      150,
      7,
    ]);
    expect(cam.takePendingScroll()).toBe(58500); // Day 7 noon centred
  });

  test("motion on: day-pick zoom springs down, settle springs to the nearest day, exit restores 150%", async () => {
    const { group: cam } = await fresh(false);
    cam.resetSession();
    cam.setViewportHeight(1000);
    cam.enterDayPick(20);
    runUntilIdle();
    expect(cam.zoomPercent.value).toBe(20);
    cam.nudgeDayBrowse(1.4);
    let rested = false;
    cam.settleDayBrowse(() => (rested = true));
    runUntilIdle();
    expect([rested, cam.dayBrowseProgress.value, cam.focusedDay.value]).toEqual([true, 1, 2]);
    cam.exitDayPick();
    runUntilIdle();
    expect([cam.dayPickActive.value, cam.axisChromeVisible.value, cam.zoomPercent.value]).toEqual([false, true, 150]);
  });

  test("jumping to an absolute minute leaves day-pick and focuses its day", async () => {
    const { group: cam } = await fresh(true);
    cam.resetSession();
    cam.setViewportHeight(1000);
    cam.enterDayPick(20);
    cam.jumpToAbs(3 * 1440 + 60);
    // Day-pick is left first, then the scroll is measured: Day 4 01:00 centred (T42, D9; was 6750).
    expect([cam.dayPickActive.value, cam.focusedDay.value, cam.takePendingScroll()]).toEqual([false, 4, 27375]);
  });
});

describe("Home viewport (date axis, 801-day strip)", () => {
  test("jump to a date: noon centred, midnight pinned near the top, a far date moves the strip", async () => {
    const { home: vp, timeMath } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.jumpToDate("2026-09-15", 720); // today is day 400 of the strip; 100%: 6,000 px a day (T60)
    expect([vp.takePendingScroll(), vp.focusedDate.value]).toEqual([2402500, "2026-09-15"]);
    vp.jumpToDate("2026-09-15", 0);
    expect(vp.takePendingScroll()).toBe(2399920);
    vp.jumpToDate("2029-06-11", 720);
    expect([vp.originDate.value, vp.takePendingScroll()]).toEqual([timeMath.addDays("2029-06-11", -400), 2402500]);
  });

  test("zoom keeps the date and minute under the anchor; zoom caps at 200%", async () => {
    const { home: vp } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.setScrollTop(2402500);
    vp.setZoom(50);
    expect(vp.takePendingScroll()).toBe(1201000);
    vp.nudgeZoom(100);
    expect(vp.zoomPercent.value).toBe(200);
  });

  test("day-pick: browsing moves the focused date; exit lands on that date at the centre hour", async () => {
    const { home: vp } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.jumpToDate("2026-09-15", 720);
    vp.setScrollTop(vp.takePendingScroll() ?? 0);
    vp.enterDayPick(20);
    expect([vp.dayPickActive.value, vp.axisChromeVisible.value, vp.zoomPercent.value]).toEqual([true, false, 20]);
    vp.nudgeDayBrowse(2.2);
    expect(vp.focusedDate.value).toBe("2026-09-17");
    vp.exitDayPickAtCentreHour();
    expect([vp.dayPickActive.value, vp.zoomPercent.value, vp.focusedDate.value]).toEqual([false, 100, "2026-09-17"]);
    expect(vp.takePendingScroll()).toBe(2415750); // 17 Sep 17:00 centred
  });

  test("canvas follow: the canvas at now springs to the armed date next frame; one that leaves first does not", async () => {
    const { home: vp } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.armCanvasFollow("2026-09-10", 600);
    vp.noteCanvasAtNow();
    runFrames(1);
    expect([vp.focusedDate.value, vp.takePendingScroll()]).toEqual(["2026-09-10", 2372000]);
    vp.armCanvasFollow("2026-09-12", 600);
    vp.noteCanvasAtNow();
    vp.clearCanvasAtNow();
    runFrames(1);
    expect(vp.takePendingScroll()).toBeNull();
  });

  test("motion on: Now leaves day-pick and springs to now", async () => {
    const { home: vp } = await fresh(false);
    vp.setViewportHeight(1000);
    vp.enterDayPick(20);
    runUntilIdle();
    vp.jumpToNow();
    expect([vp.dayPickActive.value, vp.zoomPercent.value]).toEqual([false, 100]);
    runUntilIdle();
    expect(vp.takePendingScroll()).toBeCloseTo(2402125, 0); // 10:30 centred
  });
});

/** What the canvas shell does with a requested scroll: the page takes it, the camera reads it back. */
function land(cam: { takePendingScroll: () => number | null; setScrollTop: (t: number) => void }) {
  const top = cam.takePendingScroll();
  if (top != null) cam.setScrollTop(top);
}
/** Frames run one by one, the shell landing each frame's scroll, until nothing moves. */
function settle(cam: Parameters<typeof land>[0]) {
  for (let i = 0; i < 5000 && frames.size > 0; i++) {
    runFrames(1);
    land(cam);
  }
}

describe("zoom steps move (V3.4 T77)", () => {
  // Home at 100%, 1000 px: a day is 6,000 px; the strip's top at 2,402,500 puts 2,402,800 under y = 300.
  const ANCHOR = 2402800;

  test("Q3, Q5: a step springs to its target, shown at once; the point under the anchor stays each frame", async () => {
    const { home: vp } = await fresh(false);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.setScrollTop(2402500);
    vp.setZoom(50, 300);
    expect([vp.zoomTarget.value, vp.zoomPercent.value]).toEqual([50, 100]);
    const seen: number[] = [];
    for (let i = 0; i < 5000 && frames.size > 0; i++) {
      runFrames(1);
      land(vp);
      seen.push(vp.zoomPercent.value);
      expect(vp.scrollTop.value + 300).toBeCloseTo((ANCHOR * vp.zoomPercent.value) / 100, 3);
    }
    expect(seen.length).toBeGreaterThan(5);
    expect(seen.some((z) => z > 50 && z < 100)).toBe(true);
    expect([vp.zoomPercent.value, vp.zoomTarget.value, vp.scrollTop.value]).toEqual([50, 50, ANCHOR / 2 - 300]);
  });

  test("Q4: notches during the motion add to the target; the latest one's pointer is the anchor", async () => {
    const { home: vp } = await fresh(false);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.setScrollTop(2402500);
    vp.nudgeZoom(-1, 300);
    vp.nudgeZoom(-1, 300);
    expect(vp.zoomTarget.value).toBe(90);
    runFrames(1);
    land(vp);
    const z = vp.zoomPercent.value;
    const held = ((vp.scrollTop.value + 500) * 100) / z; // the point under the next notch, at 100%
    vp.nudgeZoom(-1, 500);
    expect(vp.zoomTarget.value).toBe(85);
    settle(vp);
    expect(vp.zoomPercent.value).toBe(85);
    expect(vp.scrollTop.value + 500).toBeCloseTo((held * 85) / 100, 3);
  });

  test("Q6: a press (the camera stopped) ends the zoom at its target at once", async () => {
    const { home: vp } = await fresh(false);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.setScrollTop(2402500);
    vp.setZoom(50, 300);
    runFrames(2);
    land(vp);
    expect(vp.zoomPercent.value).toBeGreaterThan(50);
    vp.stopScrollAnim();
    land(vp);
    expect([vp.zoomPercent.value, vp.zoomTarget.value, vp.scrollTop.value, frames.size]).toEqual([50, 50, ANCHOR / 2 - 300, 0]);
  });

  test("a jump during the motion is measured at the zoom's end, and stays", async () => {
    const { home: vp } = await fresh(false);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.setScrollTop(2402500);
    vp.setZoom(50, 300);
    runFrames(2);
    land(vp);
    vp.jumpToDate("2026-09-15", 720);
    expect([vp.zoomPercent.value, vp.takePendingScroll()]).toEqual([50, 1201000]); // noon centred at 50%
    settle(vp);
    expect(vp.takePendingScroll()).toBeNull();
    vp.setZoom(100);
    runFrames(1);
    vp.jumpToNow(); // Now springs from the zoom's end too
    expect(vp.zoomPercent.value).toBe(100);
  });

  test("day-pick entered during the motion goes back to the step's target", async () => {
    const { home: vp } = await fresh(false);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.setScrollTop(2402500);
    vp.setZoom(50);
    runFrames(2);
    land(vp);
    vp.enterDayPick(20);
    expect([vp.priorZoomPercent.value, vp.zoomTarget.value]).toEqual([50, vp.zoomPercent.value]);
    settle(vp);
    expect(vp.zoomPercent.value).toBe(20);
    vp.exitDayPick();
    settle(vp);
    expect([vp.dayPickActive.value, vp.zoomPercent.value]).toEqual([false, 50]);
  });

  test("Q9: reduced motion zooms at once, the target the zoom", async () => {
    const { home: vp } = await fresh(true);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.setScrollTop(2402500);
    vp.setZoom(50, 300);
    expect([vp.zoomPercent.value, vp.zoomTarget.value, vp.takePendingScroll(), frames.size]).toEqual([50, 50, ANCHOR / 2 - 300, 0]);
  });

  test("Q7: wheel notches add up on the camera spring, never past an end; a notch ends a zoom first", async () => {
    const { home: vp } = await fresh(false);
    vp.setViewportHeight(1000);
    vp.takePendingScroll();
    vp.setScrollTop(2402500);
    vp.scrollBy(200);
    expect(vp.takePendingScroll()).toBeNull(); // no jump: the spring moves it
    vp.scrollBy(200);
    settle(vp);
    expect(vp.scrollTop.value).toBeCloseTo(2402900, 0);
    vp.setScrollTop(100);
    vp.scrollBy(-1000);
    vp.scrollBy(200); // from the top it is going to (0), not from -900
    settle(vp);
    expect(vp.scrollTop.value).toBeCloseTo(200, 0);
    vp.setZoom(50);
    runFrames(1);
    vp.scrollBy(100);
    expect(vp.zoomPercent.value).toBe(50);
  });

  test("Q10, Q11: the presets; the sandbox adds its 150% default", async () => {
    const { home, group } = await fresh(true);
    const rows = (p: { zoom: number; hours: number; isDefault: boolean }[]) => p.map((r) => `${r.zoom}:${r.hours}${r.isDefault ? "*" : ""}`);
    expect(rows(home.zoomPresets)).toEqual(["35:12", "65:6", "100:4*", "200:2"]);
    expect(rows(group.zoomPresets)).toEqual(["35:12", "65:6", "100:4", "150:2.7*", "200:2"]);
    group.resetSession();
    group.setViewportHeight(1000);
    group.setZoom(65);
    expect([group.zoomPercent.value, group.zoomTarget.value]).toEqual([65, 65]);
  });
});
