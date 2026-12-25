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
    for (const cb of due.values()) cb(elapsed);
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
  elapsed = 0;
  vi.stubGlobal("performance", { now: () => elapsed });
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

test("Home and the sandbox keep independent scroll requests and day selection", async () => {
  const { home, group } = await fresh(true);
  home.requestScrollTo(320);
  group.requestScrollTo(180);
  expect(group.takePendingScroll()).toBe(180);
  expect(group.takePendingScroll()).toBeNull();
  expect(home.takePendingScroll()).toBe(320);

  home.setZoom(125);
  home.enterDayPick(2);
  group.enterDayPick(2);
  group.exitDayPick(5);
  expect(group.focusedDay.value).toBe(5);
  expect(group.zoomPercent.value).toBe(150);
  expect(home.dayPickActive.value).toBe(true);
  expect(home.axisChromeVisible.value).toBe(false);
  home.exitDayPick("2026-10-03");
  expect(home.focusedDate.value).toBe("2026-10-03");
  expect(home.zoomPercent.value).toBe(125);
  expect(group.focusedDay.value).toBe(5);
});

describe("sandbox camera (relative days, spacer)", () => {
  test("sandbox scroll and zoom follow the Home navigation springs", async () => {
    const { group } = await fresh(false);
    const { navigationSpring, SpringValue } = await import("../../src/lib/timeline/spring");
    function firstFrame(from: number, to: number, stiffness: number) {
      const s = new SpringValue(from, navigationSpring(stiffness));
      s.setTarget(to);
      s.step(0.016);
      return s.value;
    }
    group.resetSession();
    group.scrollBy(100);
    group.scrollBy(100);
    runFrames();
    land(group);
    expect(group.scrollTop.value).toBeCloseTo(firstFrame(0, 200, 150), 4);
    settle(group);
    expect(group.scrollTop.value).toBe(200);
    group.setZoom(100);
    runFrames();
    expect(group.zoomPercent.value).toBeCloseTo(firstFrame(150, 100, 210), 4);
    settle(group);
  });

  test("the Group opens at 0h and follows a member into another day", async () => {
    const { group } = await fresh(true);
    group.resetSession();
    group.setViewportHeight(1000);
    group.jumpToDay(1, 0);
    land(group);
    expect(group.absAtY(group.scrollTop.value + 500)).toBeCloseTo(0);
    group.animateJumpToAbs(1600);
    land(group);
    expect(group.focusedDay.value).toBe(2);
    group.setScrollTop(0);
    group.syncFocusedDayFromScroll();
    expect(group.focusedDay.value).toBe(1);
  });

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
  test("the rail and review share a clock, but only the rail updates within the same minute", async () => {
    const { home } = await fresh(true);
    const { useNowCluster, currentMinute, currentTime } = await import("../../src/composables/useNowCluster");
    const page = new EventTarget();
    vi.stubGlobal("document", page);
    const cluster = useNowCluster({ ...home, onInvalidate: () => {} });
    cluster.startTicks();
    const before = currentMinute.value;
    try {
      vi.setSystemTime(new Date(2026, 8, 15, 10, 30, 59));
      page.dispatchEvent(new Event("visibilitychange"));
      expect(currentTime.value.getSeconds()).toBe(59);
      expect(currentMinute.value).toBe(before);
      vi.setSystemTime(new Date(2026, 8, 15, 10, 31, 1));
      page.dispatchEvent(new Event("visibilitychange"));
      expect(currentMinute.value).toEqual(new Date(2026, 8, 15, 10, 31));
    } finally {
      cluster.stopTicks();
    }
    vi.setSystemTime(new Date(2026, 8, 16));
    page.dispatchEvent(new Event("visibilitychange"));
    expect(currentMinute.value).toEqual(new Date(2026, 8, 15, 10, 31));
  });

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

  test("Home follows local midnight on opening and on Now, including a second midnight", async () => {
    const { home: vp } = await fresh(true);
    vp.jumpToDate("2026-09-15", 630);
    land(vp);
    vp.noteCanvasAtNow();
    for (const day of [15, 16]) {
      vi.setSystemTime(new Date(2026, 8, day + 1, 0, 0, 1));
      vp.followAtMidnight(`2026-09-${day}`);
      land(vp);
      expect(vp.focusedDate.value).toBe(`2026-09-${day + 1}`);
    }
  });

  test("each request opens the calendar from the centre of the pressed label, even at the same position", async () => {
    const { home } = await fresh(false);
    const currentTarget = { getBoundingClientRect: () => ({ left: 30, top: 40, width: 28, height: 11 }) };
    const event = { currentTarget } as unknown as MouseEvent;
    home.openCalendar(event);
    const first = home.calendarOrigin.value;
    expect(first).toEqual({ x: 44, y: 45.5 });
    home.openCalendar(event);
    expect(home.calendarOrigin.value).not.toBe(first);
  });

  test.each(["scroll", "day pick", "review", "calendar", "leave"])("midnight respects %s", async (mode) => {
    const { home: vp } = await fresh(true);
    vp.jumpToNow();
    land(vp);
    if (mode === "scroll") vp.setScrollTop(vp.scrollTop.value + 80);
    if (mode === "day pick") vp.enterDayPick(2);
    if (mode === "review") vp.animateJumpToDate("2026-09-15", 630);
    if (mode === "calendar") vp.jumpToDate("2026-09-12", 720);
    if (mode === "leave") vp.clearCanvasAtNow();
    land(vp);
    const before = vp.focusedDate.value;
    vi.setSystemTime(new Date(2026, 8, 16));
    vp.followAtMidnight("2026-09-15");
    expect(vp.focusedDate.value).toBe(before);
    expect(vp.takePendingScroll()).toBeNull();
  });
});

/** What the canvas shell does with a requested scroll: the page takes it, the camera reads it back. */
function land(cam: { takePendingScroll: () => number | null; setScrollTop: (t: number) => void }) {
  const top = cam.takePendingScroll();
  if (top != null) cam.setScrollTop(top);
}
/** Frames run one by one, the shell landing each frame's scroll, until nothing moves. */
function settle(cam: Parameters<typeof land>[0], onFrame?: () => void) {
  for (let i = 0; i < 5000 && frames.size > 0; i++) {
    runFrames(1);
    land(cam);
    onFrame?.();
  }
}

describe("Home navigation", () => {
  test("crossing midnight changes the date immediately and slides the rail for 280 milliseconds", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.jumpToDate("2026-09-15", 720);
    const noon = home.takePendingScroll()!;
    home.setScrollTop(noon - 3001);
    home.syncFocusedDateFromScroll();
    expect(home.reviewDate.value).toBe("2026-09-14");
    expect(home.railSlide.value).toBe(1);
    runFrames(6);
    expect(home.railSlide.value).toBeCloseTo(0.42248, 5);
    runFrames(11);
    expect(home.railSlide.value).toBeGreaterThan(0);
    runFrames();
    expect([home.railSlide.value, frames.size]).toEqual([0, 0]);
  });

  test("reversing or scrolling further starts at the visible date without queuing slides", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.jumpToDate("2026-09-15", 720);
    const noon = home.takePendingScroll()!;
    for (const days of [1, 0, -1, -2, -1]) {
      const before = Number(home.focusedDate.value.slice(-2)) + home.railSlide.value;
      home.setScrollTop(noon + days * 6000);
      home.syncFocusedDateFromScroll();
      expect(15 + days + home.railSlide.value).toBeCloseTo(before, 8);
      expect(frames.size).toBe(1);
      runFrames(4);
    }
    runFrames(18);
    expect([home.focusedDate.value, home.railSlide.value, frames.size]).toEqual(["2026-09-14", 0, 0]);
  });

  test("day selection centres noon immediately and shares the canvas slide, including a second click or reversal", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.jumpToDate("2026-09-15", 720);
    const noon = home.takePendingScroll()!;
    for (const day of [16, 17, 15, 18]) {
      const before = Number(home.focusedDate.value.slice(-2)) + home.railSlide.value;
      const iso = `2026-09-${day}`;
      home.jumpToDate(iso, 720, "slide");
      expect(home.reviewDate.value).toBe(iso);
      land(home);
      home.syncFocusedDateFromScroll();
      expect(home.scrollTop.value).toBe(noon + (day - 15) * 6000);
      expect(day + home.railSlide.value).toBeCloseTo(before, 8);
      expect(frames.size).toBe(1);
      runFrames(6);
      expect(home.railSlide.value).toBeCloseTo((before - day) * 0.42248, 4);
    }
    runFrames(11);
    expect(home.railSlide.value).toBeLessThan(0);
    runFrames();
    expect([home.railSlide.value, frames.size]).toEqual([0, 0]);
  });

  test("a rail click continues a scroll across New Year and a calendar return clears the slide", async () => {
    for (const reduced of [false, true]) {
      const { home } = await fresh(reduced);
      home.setViewportHeight(1000);
      home.jumpToDate("2026-12-30", 720);
      home.setScrollTop(home.takePendingScroll()! + 3001);
      home.syncFocusedDateFromScroll();
      expect(home.railSlide.value).toBe(reduced ? 0 : -1);
      runFrames(4);
      const from = home.railSlide.value;
      home.jumpToDate("2027-01-01", 720, "slide");
      expect(home.railSlide.value).toBe(reduced ? 0 : from - 1);
      expect(home.focusedDate.value).toBe("2027-01-01");
      expect(frames.size).toBe(reduced ? 0 : 1);
      home.jumpToDate("2027-01-02", 720);
      expect([home.railSlide.value, frames.size]).toEqual([0, 0]);
    }
  });

  test("a wheel step follows the same 280 millisecond slide through the day pick zoom", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.enterDayPick(2);
    home.nudgeDayBrowse(1, "slide");
    expect(home.dayBrowseProgress.value).toBe(400);
    runFrames(6);
    expect(home.dayBrowseProgress.value).toBeCloseTo(401 - 0.42248, 5);
    expect(home.zoomPercent.value).toBeLessThan(100);
    expect(home.focusedDate.value).toBe("2026-09-16");
    const height = 6000 * home.zoomPercent.value / 100;
    expect(home.takePendingScroll()).toBeCloseTo((home.dayBrowseProgress.value + 0.5) * height - 500);
    runFrames(11);
    expect(home.dayBrowseProgress.value).toBeLessThan(401);
    runFrames();
    expect(home.dayBrowseProgress.value).toBe(401);
  });

  test("wheel steps combine and reverse without losing the fractional hour or queuing travel", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.enterDayPick(2);
    settle(home);
    for (const step of [100, 100, -100]) {
      const visible = home.dayBrowseProgress.value;
      home.nudgeDayBrowse(step / 48, "slide");
      expect(home.dayBrowseProgress.value).toBeCloseTo(visible, 8);
      expect(frames.size).toBe(1);
      runFrames(4);
    }
    runFrames(18);
    expect(home.dayBrowseProgress.value).toBeCloseTo(400 + 100 / 48, 8);
    home.exitDayPickAtCentreHour();
    settle(home);
    expect([home.focusedDate.value, home.zoomPercent.value, home.scrollTop.value]).toEqual(["2026-09-17", 100, 2415000]);
  });

  test("drag, touchpad and Now interrupt a wheel slide at the visible position", async () => {
    const { home } = await fresh(false);
    home.enterDayPick(2);
    home.nudgeDayBrowse(1, "slide");
    runFrames(4);
    const visible = home.dayBrowseProgress.value;
    expect(visible).toBeLessThan(401);
    home.nudgeDayBrowse(-0.125);
    settle(home);
    expect(home.dayBrowseProgress.value).toBeCloseTo(visible - 0.125);
    home.nudgeDayBrowse(2, "slide");
    runFrames(2);
    home.jumpToNow();
    settle(home);
    expect([home.focusedDate.value, home.dayPickActive.value]).toEqual(["2026-09-15", false]);
  });

  test("reduced motion skips wheel travel and the strip clamps the destination", async () => {
    const { home } = await fresh(true);
    home.enterDayPick(2);
    home.nudgeDayBrowse(1, "slide");
    expect(home.dayBrowseProgress.value).toBe(401);
    home.nudgeDayBrowse(600, "slide");
    expect(home.dayBrowseProgress.value).toBe(800);
    home.nudgeDayBrowse(-1, "slide");
    expect([home.dayBrowseProgress.value, frames.size]).toEqual([799, 0]);
  });

  test("settling a click or leaving Home drops the unfinished wheel step", async () => {
    const { home } = await fresh(false);
    home.enterDayPick(2);
    home.nudgeDayBrowse(1, "slide");
    runFrames(3);
    home.settleDayBrowse();
    settle(home);
    expect(home.dayBrowseProgress.value).toBe(400);
    home.nudgeDayBrowse(2, "slide");
    runFrames(2);
    home.clearCanvasAtNow();
    expect([home.dayPickActive.value, home.zoomPercent.value, frames.size]).toEqual([false, 100, 0]);
  });

  test("a delayed last frame still lands the wheel at the requested hour", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.enterDayPick(2);
    home.nudgeDayBrowse(-100 / 48, "slide");
    runFrames(3);
    home.exitDayPickAtCentreHour();
    settle(home);
    expect([home.focusedDate.value, home.scrollTop.value]).toEqual(["2026-09-13", 2390000]);
  });

  test("clicking another date during a day pick slides the rail when the regular zoom returns", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.jumpToDate("2026-09-15", 720);
    land(home);
    home.enterDayPick(2);
    settle(home);
    home.nudgeDayBrowse(1);
    home.settleDayBrowse(() => home.exitDayPick("2026-09-17"));
    for (let i = 0; i < 500 && home.dayPickActive.value; i++) {
      runFrames();
      land(home);
    }
    expect([home.focusedDate.value, home.zoomPercent.value]).toEqual(["2026-09-17", 100]);
    expect(home.railSlide.value).toBe(-1);
    runFrames(18);
    expect(home.railSlide.value).toBe(0);
  });

  test("direct rail browsing takes over, and a distant scroll never plays days in sequence", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.jumpToDate("2026-09-15", 720);
    const noon = home.takePendingScroll()!;
    home.setScrollTop(noon + 60000);
    home.syncFocusedDateFromScroll();
    expect([home.focusedDate.value, home.railSlide.value]).toEqual(["2026-09-25", 0]);
    home.setScrollTop(noon + 54000);
    home.syncFocusedDateFromScroll();
    runFrames(3);
    expect(home.railSlide.value).toBeGreaterThan(0);
    home.enterDayPick(2);
    expect(home.railSlide.value).toBe(0);
    home.nudgeDayBrowse(1.25);
    runUntilIdle();
    expect([home.focusedDate.value, home.railSlide.value]).toEqual(["2026-09-25", 0]);
  });

  test("calendar jumps show only the requested review day while the rail follows the canvas", async () => {
    const { home } = await fresh(false);
    home.jumpToDate("2026-09-22", 720);
    land(home);
    home.animateJumpToDate("2026-09-15", 720);
    const rail = new Set<string>();
    settle(home, () => {
      home.syncFocusedDateFromScroll();
      rail.add(home.focusedDate.value);
      expect(home.railSlide.value).toBe(0);
      expect(home.reviewDate.value).toBe("2026-09-15");
    });
    expect(rail.size).toBeGreaterThan(2);
    expect(home.focusedDate.value).toBe("2026-09-15");
  });

  test("a second calendar pick replaces the first, and a press or wheel hands the review back to the canvas", async () => {
    const { home } = await fresh(false);
    home.jumpToDate("2026-09-22", 720);
    land(home);
    for (const interrupt of [() => home.stopScrollAnim(), () => home.scrollBy(-120)]) {
      home.animateJumpToDate("2026-09-08", 720);
      runFrames(5);
      land(home);
      home.animateJumpToDate("2026-09-25", 720);
      runFrames(3);
      land(home);
      home.syncFocusedDateFromScroll();
      expect(home.reviewDate.value).toBe("2026-09-25");
      expect(home.focusedDate.value).not.toBe(home.reviewDate.value);
      interrupt();
      expect(home.reviewDate.value).toBe(home.focusedDate.value);
      settle(home);
    }
  });

  test("the return from a jump near midnight never flashes tomorrow", async () => {
    const { home } = await fresh(false);
    home.jumpToDate("2026-09-12", 720);
    land(home);
    home.animateJumpToDate("2026-09-19", 1439);
    settle(home, () => {
      home.syncFocusedDateFromScroll();
      expect(home.focusedDate.value <= "2026-09-19").toBe(true);
    });
    expect(home.focusedDate.value).toBe("2026-09-19");
  });

  // Station Sign, sampled after 160ms (ten 16ms frames) at the same zoom.
  test.each([
    ["scroll", 120], ["Now", 120], ["Show on timeline", 120],
    ["Now", 1500], // six hours at 250px per hour
    ["scroll", 18000], // even three days of wheel travel stop smoothly
  ] as const)("%s keeps the smooth stop over %ipx", async (action, distance) => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.jumpToDate("2026-09-15", 630);
    const target = home.takePendingScroll()!;
    home.setScrollTop(target - distance);
    if (action === "scroll") home.scrollBy(distance);
    if (action === "Now") home.jumpToNow();
    if (action === "Show on timeline") home.animateJumpToDate("2026-09-15", 630);
    runFrames(10);
    land(home);
    expect((home.scrollTop.value - target + distance) / distance).toBeCloseTo(71.30017 / 120, 7);
    settle(home, () => expect(home.scrollTop.value).toBeLessThanOrEqual(target));
    expect([home.scrollTop.value, frames.size]).toEqual([target, 0]);
  });

  async function startBeforeNow(hours: number, zoom = 100, reduced = false) {
    const { home, timeMath } = await fresh(reduced);
    home.setZoom(zoom);
    settle(home);
    home.jumpToDate("2026-09-15", 630);
    const target = home.takePendingScroll()!;
    home.setScrollTop(target - hours * timeMath.hourHeightPx(zoom, home.viewportHeight.value));
    home.syncFocusedDateFromScroll();
    return { home, target };
  }

  test.each([
    ["Now", 53, 100, 12],
    ["Now", -72, 5, 16.85],
    ["Show on timeline", 72, 100, 16.85],
    ["Show on timeline", -72, 200, 16.85],
    ["Now", 100, 100, 24],
    ["Show on timeline", -240, 100, 24],
  ] as const)("%s over %i hours at zoom %i passes the target once by %f pixels", async (action, hours, zoom, expected) => {
    const { home, target } = await startBeforeNow(hours, zoom);
    if (action === "Now") home.jumpToNow();
    else home.animateJumpToDate("2026-09-15", 630);

    const offsets: number[] = [];
    settle(home, () => offsets.push((home.scrollTop.value - target) * Math.sign(hours)));
    const peak = Math.max(...offsets);
    expect(peak).toBeCloseTo(expected, 0);
    const turn = offsets.indexOf(peak);
    for (let i = 1; i < offsets.length; i++) {
      if (i <= turn) expect(offsets[i]).toBeGreaterThanOrEqual(offsets[i - 1]);
      else expect(offsets[i]).toBeLessThanOrEqual(offsets[i - 1]);
    }
    expect(offsets.slice(turn).some(value => value > 0 && value < peak)).toBe(true);
    expect([home.scrollTop.value, frames.size]).toEqual([target, 0]);
  });

  test("a wheel move during the overshoot takes over from the displayed position", async () => {
    const { home, target } = await startBeforeNow(72);
    home.jumpToNow();
    let from: number | undefined;
    settle(home, () => {
      if (from == null && home.scrollTop.value > target + 8) {
        from = home.scrollTop.value;
        home.scrollBy(120);
      }
    });
    expect(from).toBeDefined();
    expect(home.scrollTop.value).toBeCloseTo(from! + 120, 4);
  });

  test("reduced motion lands a long jump immediately", async () => {
    const { home, target } = await startBeforeNow(72, 100, true);
    home.jumpToNow();
    expect([home.takePendingScroll(), frames.size]).toEqual([target, 0]);
  });

  test("the Home zoom uses the faster Station Sign response; day browsing keeps its original spring", async () => {
    const { home } = await fresh(false);
    home.setZoom(50);
    runFrames(10);
    land(home);
    expect(home.zoomPercent.value).toBeCloseTo(65.83743, 4);
    const zoom = home.zoomPercent.value;
    home.enterDayPick(20);
    runFrames();
    expect(home.zoomPercent.value).toBeCloseTo(zoom + (20 - zoom) * 280 * 0.016 ** 2, 2);
    settle(home);
    home.exitDayPick();
    settle(home);
    expect(home.zoomPercent.value).toBe(50);
  });

  test("a touchpad burst keeps one pending frame and a day pick stops the scroll", async () => {
    const { home } = await fresh(false);
    home.scrollBy(3);
    const frame = [...frames.keys()];
    home.scrollBy(6);
    home.scrollBy(-2);
    expect([...frames.keys()]).toEqual(frame);
    runFrames(2);
    land(home);
    home.enterDayPick(20);
    expect(frames.size).toBe(1);
    settle(home);
    expect(home.zoomPercent.value).toBe(20);
  });

  test("a wheel movement during zoom starts at the final anchored position", async () => {
    const { home } = await fresh(false);
    home.setViewportHeight(1000);
    home.takePendingScroll();
    home.setScrollTop(2402500);
    home.setZoom(50, 300);
    runFrames(2);
    land(home);
    home.scrollBy(120);
    settle(home);
    expect(home.scrollTop.value).toBeCloseTo(1201100 + 120, 3);
  });
});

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
