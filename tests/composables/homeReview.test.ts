import { expect, test, vi } from "vitest";
import { createRenderer, effectScope, h, nextTick, ref } from "vue";
import { useReviewDayMotion } from "../../src/composables/useReviewDayMotion";
import { useReduceMotion } from "../../src/composables/useReduceMotion";
import { clockLayout, CLOCK_MIN_HEIGHT, CLOCK_STACK_HEIGHT } from "../../src/lib/motion/reviewClock";
import { useHomeReview, provideHomeReview } from "../../src/composables/useHomeReview";
import { useActivities } from "../../src/composables/useActivities";
import { useCategories } from "../../src/composables/useCategories";
import { useTimelineViewport } from "../../src/composables/useTimelineViewport";
import { freshDb } from "../support/db";

// Exercise the real provider, injection and mounted hooks without a browser element.
const node = () => ({});
const renderer = createRenderer<object, object>({
  createElement: node, createComment: node, createText: node,
  parentNode: () => null, nextSibling: () => null,
  insert: vi.fn(), remove: vi.fn(), setText: vi.fn(), setElementText: vi.fn(), patchProp: vi.fn(),
});

test("Home shares one selected day, its live rows and filters with the editor and both side panels", async () => {
  await freshDb();
  const store = useActivities();
  await Promise.all([store.refresh(), useCategories().refresh()]);
  const row = await store.create({ start_at: "2026-09-14T23:00:00Z", end_at: "2026-09-15T00:00:00Z" });
  const viewport = useTimelineViewport();
  viewport.originDate.value = "2026-09-14";
  viewport.focusedDate.value = "2026-09-15";
  let review!: ReturnType<typeof provideHomeReview>;
  const child = { setup() {
    expect(useHomeReview()).toBe(review);
    return () => null;
  } };
  const app = renderer.createApp({ setup() {
    review = provideHomeReview();
    return () => h(child);
  } });
  app.mount({});
  try {
    expect(review.summary.value.totalMinutes).toBe(60);
    expect(review.byId.value.get(row.id)?.id).toBe(row.id);
    expect(review.openGaps.value).toEqual([]);
    const forDay = vi.fn(() => []);
    review.gaps.value = { forDay, fill: vi.fn() };
    expect(review.openGaps.value).toEqual([]);
    expect(forDay).toHaveBeenCalledWith(1440);
    review.filter.value = "uncategorized";
    expect(review.matches(row)).toBe(true);
    review.filter.value = "topic:Other";
    expect(review.matches(row)).toBe(false);
    expect(review.summary.value.activities).toHaveLength(1);
    review.hovered.value = row.id;
    viewport.focusedDate.value = "2026-09-16";
    await nextTick();
    expect(review.hovered.value).toBeNull();
    expect(review.summary.value.totalMinutes).toBe(0);
    expect(review.midnight.value).toBe(2880);
    expect(review.filter.value).toBe("topic:Other");
  } finally {
    app.unmount();
  }
});

test("each side of Home follows the latest day change and respects either reduced motion switch", async () => {
  const day = ref("2026-09-15");
  const { reduceMotion, osReduce } = useReduceMotion();
  const scope = effectScope();
  const direction = scope.run(() => useReviewDayMotion(day))!;
  try {
    day.value = "2026-09-12";
    await nextTick();
    expect(direction.value).toBe("review-day-earlier");
    day.value = "2026-09-20";
    await nextTick();
    expect(direction.value).toBe("review-day-later");
    reduceMotion.value = true;
    expect(direction.value).toBeUndefined();
    reduceMotion.value = false;
    osReduce.value = true;
    expect(direction.value).toBeUndefined();
  } finally {
    reduceMotion.value = osReduce.value = false;
    scope.stop();
  }
});

test("the clock follows every pixel across the former 224px jump, with no movement beyond the endpoints", () => {
  const start = clockLayout(CLOCK_STACK_HEIGHT, false);
  expect(start).toMatchObject({ "--stack": 1, "--across": 0 });
  let last = start;
  for (let h = CLOCK_STACK_HEIGHT - 1; h >= CLOCK_MIN_HEIGHT; h--) {
    const current = clockLayout(h, false);
    const dx = current["--across"] - last["--across"];
    const dy = last["--stack"] - current["--stack"];
    expect(Math.min(dx, dy)).toBeGreaterThanOrEqual(0);
    expect(Math.max(dx, dy)).toBeLessThan(0.012);
    last = current;
  }
  expect(last).toEqual({ height: "96px", "--stack": 0, "--across": 1 });
  expect(clockLayout(-100, false)).toEqual(last);
  expect(clockLayout(224, true)["--stack"]).toBe(1);
  expect(clockLayout(223, true)["--across"]).toBe(1);
});
