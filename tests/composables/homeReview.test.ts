import { expect, test, vi } from "vitest";
import { createRenderer, effectScope, h, nextTick, ref } from "vue";
import { useReviewDayMotion } from "../../src/composables/useReviewDayMotion";
import { useReduceMotion } from "../../src/composables/useReduceMotion";
import { clockLayout, CLOCK_MIN_HEIGHT, CLOCK_STACK_HEIGHT } from "../../src/lib/motion/reviewClock";
import { useHomeReview, provideHomeReview } from "../../src/composables/useHomeReview";
import { nameFilter } from "../../src/lib/review/homeFilter";
import { useActivities } from "../../src/composables/useActivities";
import { useCategories } from "../../src/composables/useCategories";
import { useTimelineViewport } from "../../src/composables/useTimelineViewport";
import { freshDb } from "../support/db";
import { failNextSelect, holdNextSelect } from "../support/sqlPlugin";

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
    review.filter.value = nameFilter("Other", "word");
    expect(review.matches(row)).toBe(false);
    expect(review.matches({ ...row, topic: "Some OTHER activities" })).toBe(true);
    expect(review.summary.value.activities).toHaveLength(1);
    review.hovered.value = row.id;
    viewport.focusedDate.value = "2026-09-16";
    await nextTick();
    expect(review.hovered.value).toBeNull();
    expect(review.summary.value.totalMinutes).toBe(0);
    expect(review.midnight.value).toBe(2880);
    expect(review.filter.value).toEqual(nameFilter("Other", "word"));
  } finally {
    app.unmount();
  }
});

test("cancelling an untouched gap activity clears its highlight without a pointer move", async () => {
  await freshDb();
  const store = useActivities();
  await Promise.all([store.refresh(), useCategories().refresh()]);
  let review!: ReturnType<typeof provideHomeReview>;
  const app = renderer.createApp({ setup() {
    review = provideHomeReview();
    return () => null;
  } });
  app.mount({});
  try {
    const activity = await store.create({
      start_at: "2026-09-15T05:27:00Z", end_at: "2026-09-15T05:40:00Z", start_col: 1, end_col: 1,
    }, { joined: true });
    review.hovered.value = activity.id;
    await nextTick();
    expect(review.hovered.value).toBe(activity.id);
    await store.dismiss();
    await nextTick();
    expect(review.byId.value.has(activity.id)).toBe(false);
    expect(review.hovered.value).toBeNull();
  } finally {
    app.unmount();
  }
});

async function gapActivity() {
  await freshDb();
  const store = useActivities();
  await store.refresh();
  const span = { start_at: "2026-09-15T05:27:00Z", end_at: "2026-09-15T05:40:00Z" };
  const previous = await store.create({ ...span, topic: "Previous" });
  const created = await store.create(span, { joined: true });
  store.beginName(previous.id);
  expect(store.newName.value).toBeNull();
  store.beginName(created.id);
  return { store, previous, created, span };
}

test("blur and an immediate switch to another activity save one name before leaving the new row", async () => {
  const { store, previous, created } = await gapActivity();
  store.newName.value!.topic = "  Coffee break  ";
  const release = holdNextSelect();
  const saving = store.finishName();
  const switching = store.select(previous.id);
  await nextTick();
  expect(store.selectedId.value).toBe(created.id);
  release();
  await Promise.all([saving, switching]);
  expect(store.selectedId.value).toBe(previous.id);
  expect(store.newName.value).toBeNull();
  await store.refresh();
  expect(store.activities.value.map(a => a.topic)).toEqual(["Previous", "Coffee break"]);
  store.beginName(previous.id);
  expect(store.newName.value).toBeNull();
  expect(await store.finishName()).toBe(true);
});

test("blank activity names stay discardable and a removed row cannot keep its field", async () => {
  const { store, created, span } = await gapActivity();
  store.newName.value!.topic = "   ";
  await store.dismiss();
  expect(store.newName.value).toBeNull();
  expect(store.activities.value.some(a => a.id === created.id)).toBe(false);
  const next = await store.create(span);
  store.beginName(next.id);
  store.dropRows([next.id]);
  expect(store.newName.value).toBeNull();
});

test("a failed name save keeps the draft and selection for retry, even when adding another gap", async () => {
  const { store, created, span } = await gapActivity();
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    store.newName.value!.topic = "Walk";
    failNextSelect("Write failed");
    await expect(store.create(span)).rejects.toThrow("Could not leave");
    expect(store.selectedId.value).toBe(created.id);
    expect(store.newName.value?.topic).toBe("Walk");
    expect(store.saveError.value).toContain("Write failed");
    expect(await store.finishName()).toBe(true);
    expect(store.selected.value?.topic).toBe("Walk");
    expect(store.saveError.value).toBeNull();
  } finally {
    error.mockRestore();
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
