import { beforeEach, expect, test } from "vitest";
import { useTrackingCalendars } from "../../src/composables/useTrackingCalendars";
import { buildCategoryTree, flattenTree } from "../../src/lib/categories/nest";
import { createActivity, listActivities, updateActivity } from "../../src/lib/db/activities";
import { createCategory } from "../../src/lib/db/categories";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { buildDaySummary } from "../../src/lib/review/daySummary";
import { goalLaps, readCalendars, trackingDays, trackingOptions } from "../../src/lib/review/trackingCalendar";
import { buildExportBundle } from "../../src/lib/sync/exportImport";
import { todayIso } from "../../src/lib/time/datePicker";
import { localDateMinutesToUtcIso as at } from "../../src/lib/timeline/aoInterval";
import { DOING_END } from "../../src/lib/timeline/doing";
import { freshDb } from "../support/db";
import { failNextBatchAt } from "../support/tauriCore";

beforeEach(async () => {
  await freshDb();
});

test("each tab keeps its own filter, goal, month and selection, even after a fresh settings load", async () => {
  const calendars = useTrackingCalendars();
  const work = await createCategory({ name: "Work" });
  const workTab = { key: "category:" + work.uuid, goal: 360, month: "2026-09-01", selected: "2026-09-15" };
  await calendars.load();
  await calendars.updateTab(workTab);
  await calendars.addTab("topic:Games", 120);
  expect(calendars.current.value).toEqual({ key: "topic:Games", goal: 120, month: "2026-09-01", selected: null });
  await calendars.updateTab({ month: "2026-12-01", selected: "2026-12-31" });
  await calendars.switchTab(0);
  const saved = await getSetting("tracking_calendars");
  expect(saved).toBeTruthy();
  expect(JSON.stringify(await buildExportBundle())).not.toContain("Games");
  await setSetting("tracking_calendars", "bad value");
  await calendars.load();
  expect(calendars.current.value.key).toBe("all");
  await setSetting("tracking_calendars", saved!);
  await calendars.load();
  expect(calendars.current.value).toEqual(workTab);
  await calendars.switchTab(1);
  expect(calendars.current.value).toEqual({ key: "topic:Games", goal: 120, month: "2026-12-01", selected: "2026-12-31" });
});

test("closing a calendar keeps its neighbour and the activities, and the last calendar stays", async () => {
  const calendars = useTrackingCalendars();
  await calendars.load();
  await createActivity({ topic: "A", start_at: at("2026-01-01", 30), end_at: at("2026-01-01", 45) });
  await calendars.addTab("topic:A", 1);
  await calendars.addTab("uncategorized", 1440);
  await calendars.removeTab(1);
  expect(calendars.current.value.key).toBe("uncategorized");
  await calendars.removeTab(1);
  await calendars.removeTab(0);
  expect(calendars.current.value.key).toBe("all");
  expect(calendars.book.value.tabs).toHaveLength(1);
  expect((await listActivities())[0].topic).toBe("A");
  failNextBatchAt(0);
  await expect(calendars.addTab("topic:B", 90)).rejects.toThrow();
  expect(calendars.book.value.tabs).toHaveLength(1);
});

test("invalid saved calendars cannot break startup or select an arbitrary tab", () => {
  const initial = readCalendars(null);
  expect(initial.tabs[0].selected).toBe(todayIso());
  const tab = initial.tabs[0];
  const save = (update: object) => JSON.stringify({ active: 0, tabs: [{ ...tab, ...update }] });
  for (const raw of ["{", "null", "{}", '{"active":2,"tabs":[]}', save({ goal: 0 }), save({ goal: 1441 }),
    save({ month: "2026-02-02" }), save({ selected: "2026-02-29" }), save({ key: "category:" }), save({ key: 1 })]) {
    expect(readCalendars(raw)).toEqual(initial);
  }
});

test("a nested category follows its UUID and a task matches its exact topic, including punctuation", async () => {
  const parent = await createCategory({ name: "Work" });
  const tag = await createCategory({ name: "Dev", parent_id: parent.id });
  const row = await createActivity({ topic: "Work: Dev", start_at: at("2026-09-01", 100), end_at: at("2026-09-01", 130) });
  const flat = flattenTree(buildCategoryTree([parent, tag]));
  const options = trackingOptions(flat, [row, row, { ...row, topic: "" }]);
  expect(options.map((o) => o.label)).toEqual(["All activities", "Work", "Work › Dev", "Uncategorized", "Untitled", "Work: Dev"]);
  expect(options[2]).toMatchObject({ key: "category:" + tag.uuid, filter: tag.id });
  expect(options[5].filter).toBe("topic:Work: Dev");
  const changed = trackingOptions([{ category: { ...tag, uuid: "replacement" }, depth: 0 }], []);
  expect(changed.some((o) => o.key === options[2].key)).toBe(false);
});

test("tracking and Review agree on overlaps, local midnights, Dots and a running Doing", async () => {
  const now = new Date(2026, 8, 1, 2, 30);
  const month = "2026-09-01";
  const work = await createCategory({ name: "Work" });
  const office = await createCategory({ name: "Office" });
  const overnight = await createActivity({ topic: "Deploy", start_at: at("2026-08-31", 1380), end_at: at(month, 60) });
  await updateActivity(overnight.id, { category_ids: [work.id, office.id] });
  await createActivity({ topic: "Deploy", start_at: at(month, 30), end_at: DOING_END });
  await createActivity({ topic: "Milestone", start_at: at(month, 45), end_at: at(month, 45) });
  await createActivity({ start_at: at("2026-06-01", 0), end_at: at("2026-06-01", 60) });
  await createActivity({ start_at: at("2026-10-01", 0), end_at: at("2026-10-01", 60) });
  const rows = await listActivities();
  const summary = buildDaySummary(rows, month, [work, office], now);
  const all = trackingDays(rows, month, null, now);
  expect(all.size).toBe(1);
  expect(all.get(month)).toEqual({ minutes: 180, first: 0 });
  expect(all.get(month)?.minutes).toBe(summary.totalMinutes);
  expect(trackingDays(rows, month, work.id, now).get(month)?.minutes).toBe(60);
  expect(trackingDays(rows, month, "topic:Milestone", now).get(month)).toEqual({ minutes: 0, first: 45 });
  expect(trackingDays(rows, month, "uncategorized", now).get(month)).toEqual({ minutes: 120, first: 30 });
  expect(trackingDays(rows, month, "topic:Deploy", now).get(month)?.minutes).toBe(180);
  expect(trackingDays(rows, month, "topic:deploy", now).size).toBe(0);
});

test("each extra goal adds an outer lap, keeping the latest fraction over three laps", () => {
  expect(goalLaps(0, 120)).toEqual([]);
  expect(goalLaps(60, 120)).toEqual([0.5]);
  expect(goalLaps(120, 120)).toEqual([1]);
  expect(goalLaps(210, 120)).toEqual([1, 0.75]);
  expect(goalLaps(360, 120)).toEqual([1, 1, 1]);
  expect(goalLaps(510, 120)).toEqual([1, 1, 0.25]);
});
