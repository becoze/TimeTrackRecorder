import { beforeEach, expect, test } from "vitest";
import { useTrackingCalendars } from "../../src/composables/useTrackingCalendars";
import { buildCategoryTree, flattenTree } from "../../src/lib/categories/nest";
import { createActivity, listActivities, updateActivity } from "../../src/lib/db/activities";
import { createCategory } from "../../src/lib/db/categories";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { buildDaySummary } from "../../src/lib/review/daySummary";
import { nameFilter, nameIndex, namePreviews } from "../../src/lib/review/homeFilter";
import { calendarChoice, defaultCalendar, goalProgress, readCalendars, trackingDays, trackingOptions } from "../../src/lib/review/trackingCalendar";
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
  const workTab = { ...defaultCalendar(), key: "category:" + work.uuid, goal: 360, month: "2026-09-01", selected: "2026-09-15" };
  await calendars.load();
  await calendars.updateTab(workTab);
  const games = { ...defaultCalendar(), key: "topic:Games", goal: 120, countGoal: 3, measure: "count", mode: "contains" } as const;
  await calendars.addTab(games);
  expect(calendars.current.value).toEqual({ ...games, month: "2026-09-01", selected: null });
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
  expect(calendars.current.value).toEqual({ ...games, month: "2026-12-01", selected: "2026-12-31" });
});

test("a failed date save cannot undo a later successful pick", async () => {
  const calendars = useTrackingCalendars();
  await calendars.load();
  await calendars.updateTab({ month: "2026-10-01", selected: "2026-10-01" });
  failNextBatchAt(0);
  const first = calendars.updateTab({ selected: "2026-10-03" });
  const last = calendars.updateTab({ selected: "2026-10-17" });
  expect(calendars.current.value.selected).toBe("2026-10-17");
  const results = await Promise.allSettled([first, last]);
  expect(results.map(r => r.status)).toEqual(["rejected", "fulfilled"]);
  expect(calendars.current.value.selected).toBe("2026-10-17");
  await calendars.load();
  expect(calendars.current.value.selected).toBe("2026-10-17");
});

test("closing a calendar keeps its neighbour and the activities, and the last calendar stays", async () => {
  const calendars = useTrackingCalendars();
  await calendars.load();
  await createActivity({ topic: "A", start_at: at("2026-01-01", 30), end_at: at("2026-01-01", 45) });
  await calendars.addTab({ ...defaultCalendar(), key: "topic:A", goal: 1 });
  await calendars.addTab({ ...defaultCalendar(), key: "uncategorized", goal: 1440 });
  await calendars.removeTab(1);
  expect(calendars.current.value.key).toBe("uncategorized");
  await calendars.removeTab(1);
  await calendars.removeTab(0);
  expect(calendars.current.value.key).toBe("all");
  expect(calendars.book.value.tabs).toHaveLength(1);
  expect((await listActivities())[0].topic).toBe("A");
  failNextBatchAt(0);
  await expect(calendars.addTab({ ...defaultCalendar(), key: "topic:B", goal: 90 })).rejects.toThrow();
  expect(calendars.book.value.tabs).toHaveLength(1);
});

test("invalid saved calendars cannot break startup or select an arbitrary tab", () => {
  const initial = readCalendars(null);
  expect(initial.tabs[0].selected).toBe(todayIso());
  const tab = initial.tabs[0];
  const save = (update: object) => JSON.stringify({ active: 0, tabs: [{ ...tab, ...update }] });
  for (const raw of ["{", "null", "{}", '{"active":2,"tabs":[]}', save({ goal: 0 }), save({ measure: "amount" }), save({ countGoal: 0 }),
    save({ mode: "other" }), save({ countGoal: 1.5 }), save({ goal: 1441 }),
    save({ month: "2026-02-02" }), save({ selected: "2026-02-29" }), save({ key: "category:" }), save({ key: 1 }),
    save({ goal: undefined, key: "uncategorized" }), save({ key: undefined, goal: 180 })]) {
    expect(readCalendars(raw)).toEqual(initial);
  }
});

test("nested and colourless tags keep their identity independently of activity names", async () => {
  const parent = await createCategory({ name: "Work" });
  const tag = await createCategory({ name: "Dev", parent_id: parent.id });
  const options = trackingOptions(flattenTree(buildCategoryTree([parent, tag])));
  expect(options.map(o => o.label)).toEqual(["Work", "Work › Dev"]);
  const tab = { ...defaultCalendar(), key: "category:" + tag.uuid };
  expect(calendarChoice(tab, options)?.filter).toBe(tag.id);
  expect(calendarChoice(tab, [])).toBeUndefined();
  expect(trackingOptions([{ category: { ...tag, colour: null }, depth: 0 }])[0].swatch).toBeUndefined();
  expect(calendarChoice({ ...tab, key: "category:another" }, options)).toBeUndefined();
  expect(calendarChoice({ ...tab, key: "all" }, options)?.filter).toBeNull();
  expect(calendarChoice({ ...tab, key: "uncategorized" }, options)?.filter).toBe("uncategorized");
});

test("old calendars keep their goals and picked dates and acquire exact live name filters", () => {
  const saved = { key: "topic:Work: [Dev]", goal: 180, month: "2026-12-01", selected: "2025-08-01" };
  const tab = readCalendars(JSON.stringify({ active: 0, tabs: [saved] })).tabs[0];
  const all = readCalendars(JSON.stringify({ active: 0, tabs: [{ ...saved, key: "all" }] })).tabs[0];
  expect(all).toMatchObject({ key: "all", mode: "word", goal: 180, countGoal: 1 });
  expect(tab).toEqual({ ...saved, measure: "duration", countGoal: 1, mode: "exact" });
  expect(calendarChoice(tab, [])?.filter).toEqual(nameFilter("Work: [Dev]", "exact"));
  expect(nameFilter("Work: [Dev]", "exact").pattern.test("work: [dev]")).toBe(true);
  expect(nameFilter("Work: [Dev]", "exact").pattern.test("work: D")).toBe(false);
  expect(defaultCalendar()).toEqual({ key: "all", goal: 60, countGoal: 1, measure: "duration", mode: "word" });
});

test("a saved name rule picks up new and renamed activities without freezing its results", async () => {
  const calendars = useTrackingCalendars();
  const date = "2026-09-01";
  await calendars.load();
  await calendars.updateTab({ key: "topic:work", month: date, measure: "count" });
  const saved = await getSetting("tracking_calendars");
  const filter = calendarChoice(calendars.current.value, [])!.filter;
  const matches = async () => trackingDays(await listActivities(), date, filter, new Date(2026, 9, 1)).get(date)?.count ?? 0;
  expect(await matches()).toBe(0);
  const ao = await createActivity({ topic: "Work meeting", start_at: at(date, 60), end_at: at(date, 90) });
  expect(await matches()).toBe(1);
  const tag = await createCategory({ name: "Office" });
  await updateActivity(ao.id, { category_ids: [tag.id] });
  expect(await matches()).toBe(1);
  await updateActivity(ao.id, { topic: "Working" });
  expect(await matches()).toBe(0);
  expect(await getSetting("tracking_calendars")).toBe(saved);
});

test("whole phrases have Unicode letter and number boundaries and literal punctuation", () => {
  const rule = nameFilter("work", "word").pattern;
  for (const name of ["Work", "WORK!", "a work-related task", "(work)", "work_1", "working / work"]) expect(rule.test(name)).toBe(true);
  for (const name of ["通work", "work2", "homework", "working", "worké"]) expect(rule.test(name)).toBe(false);
  const phrase = nameFilter("deep work", "word").pattern;
  expect(phrase.test("Deep focused work")).toBe(false);
  expect(phrase.test("My DEEP WORK.")).toBe(true);
});

test("case variants combine, broadened examples come first and full lists stay alphabetical", () => {
  const names = nameIndex(["Work", "WORK", "WORK", "A work", "B work", "C work", "Working", "Workout", "Homework"]
    .map(topic => ({ topic })));
  const [contains, word, exact] = namePreviews(names, "work");
  expect(contains.examples.map(n => n.label)).toEqual(["Homework", "Working", "Workout"]);
  expect(word.entries.map(n => n.label)).toEqual(["A work", "B work", "C work", "WORK"]);
  expect(word.examples.map(n => n.label)).toEqual(["A work", "B work", "C work"]);
  expect(exact.entries).toEqual([{ label: "WORK", count: 3 }]);
  expect(namePreviews(names, "new habit").every(mode => !mode.entries.length)).toBe(true);
});

test("preview counts use the same Unicode case rules as the live name filter", () => {
  const rows = ["ΟΣ", "οσ", "ος", "οσ", "Maße", "MAẞE", "MASSE", "İ", "i", "ı", "I", "i\u0307", "K", "K", "k"];
  const names = nameIndex(rows.map(topic => ({ topic })));
  for (const query of rows) {
    const exact = nameFilter(query, "exact");
    const matches = rows.filter(name => exact.pattern.test(name));
    const entries = namePreviews(names, query)[2].entries;
    expect(entries).toHaveLength(1);
    expect(entries[0].count).toBe(matches.length);
  }
  expect(namePreviews(names, "ΟΣ")[2].entries).toEqual([{ label: "οσ", count: 4 }]);
});

test("parallel Work and Pomodoro preserve activity counts and individual lengths", async () => {
  const date = "2026-09-01";
  const tag = await createCategory({ name: "Work" });
  for (const [start, end] of [[0, 120], [0, 30], [30, 40], [40, 70], [70, 80], [80, 110], [110, 120]]) {
    const row = await createActivity({ start_at: at(date, start), end_at: at(date, end) });
    await updateActivity(row.id, { category_ids: [tag.id] });
  }
  const rows = await listActivities();
  const day = buildDaySummary(rows, date, [tag]);
  expect(day.totalMinutes).toBe(120);
  expect(day.categories[0]).toMatchObject({ durationMinutes: 120, activityCount: 7 });
  expect(day.activities.reduce((sum, row) => sum + row.durationMinutes, 0)).toBe(240);
  expect(trackingDays(rows, date, tag.id, new Date()).get(date)).toMatchObject({ minutes: 120, count: 7 });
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
  expect(all.get(month)?.entries).toEqual([]);
  const entries = trackingDays(rows, month, null, now, month).get(month)?.entries;
  expect(entries).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: overnight.id, topic: "Deploy", colour: overnight.colour, startMinutes: 0, endMinutes: 60, role: "end-stub", kind: "line" }),
    expect.objectContaining({ topic: "Deploy", startMinutes: 30, endMinutes: 150, kind: "doing" }),
    expect.objectContaining({ topic: "Milestone", startMinutes: 45, endMinutes: 45, kind: "dot" }),
  ]));
  const prior = trackingDays(rows, month, work.id, now, "2026-08-31");
  expect(prior.get("2026-08-31")?.entries).toMatchObject([{ id: overnight.id, startMinutes: 1380, endMinutes: 1440, role: "start-stub" }]);
  expect(prior.get(month)?.entries).toEqual([]);
  expect(trackingDays(rows, month, work.id, now, month).get(month)?.entries).toMatchObject([{ id: overnight.id }]);
  expect(all.get(month)).toMatchObject({ minutes: 150, first: 0 });
  expect(all.get(month)).toMatchObject({ count: 3, incoming: ["Deploy"], outgoing: [], doing: ["Deploy"] });
  expect(all.get(month)?.minutes).toBe(summary.totalMinutes);
  expect(trackingDays(rows, month, work.id, now).get(month)?.minutes).toBe(60);
  expect(trackingDays(rows, month, nameFilter("Milestone", "exact"), now).get(month)).toMatchObject({ minutes: 0, first: 45 });
  expect(trackingDays(rows, month, "uncategorized", now).get(month)).toMatchObject({ minutes: 120, first: 30 });
  expect(trackingDays(rows, month, nameFilter("Deploy", "word"), now).get(month)?.minutes).toBe(150);
  expect(trackingDays(rows, month, nameFilter("deploy", "exact"), now).size).toBe(1);
});

test("an inspected day stays complete outside the visible month, without including unrelated dates", async () => {
  const picked = "2026-08-03";
  const month = "2026-09-01";
  const now = new Date(2026, 9, 1);
  const row = await createActivity({ topic: "Focus", start_at: at(month, 600), end_at: at(month, 650) });
  const rows = [row, { ...row, topic: "", start_at: at(picked, 45), end_at: at(picked, 90) },
    { ...row, start_at: at("2026-07-30", 0), end_at: at("2026-07-30", 25) },
    { ...row, start_at: at("2026-08-04", 0), end_at: at("2026-08-04", 60) }];
  expect(trackingDays(rows, month, null, now, month).size).toBe(1);
  const dates = trackingDays(rows, month, null, now, picked);
  expect(dates.size).toBe(2);
  expect(dates.get(month)).toMatchObject({ minutes: 50, first: 600 });
  expect(dates.get(picked)).toMatchObject({ minutes: 45, first: 45 });
  const old = calendarChoice({ ...defaultCalendar(), key: "topic:", mode: "exact" }, [])!;
  expect(old.label).toBe("Untitled");
  expect(trackingDays(rows, month, old.filter, now, picked).size).toBe(1);
});

test("a running AO counts immediately and crosses midnight even before the first minute passes", async () => {
  const day = "2026-10-01";
  const now = new Date(2026, 9, 1);
  const row = await createActivity({ topic: "Reading", start_at: at(day, 0), end_at: DOING_END });
  const justUnderHalf = { ...row, start_at: new Date(now.getTime() + 30001).toISOString() };
  const nextMinute = new Date(now.getTime() + 60000);
  expect(trackingDays([justUnderHalf], day, null, nextMinute).get(day)?.minutes).toBe(0);
  for (const seconds of [0, 35]) {
    const fresh = { ...row, start_at: new Date(now.getTime() + seconds * 1000).toISOString() };
    expect(trackingDays([fresh], day, null, now).get(day)).toMatchObject({ count: 1, minutes: 0, doing: ["Reading"] });
  }
  const old = { ...row, start_at: at("2026-09-29", 1380) };
  const prior = trackingDays([old], "2026-09-01", null, now, "2026-09-30");
  expect(prior.get("2026-09-30")?.entries).toMatchObject([{ kind: "line", role: "mid-stub", endMinutes: 1440 }]);
  expect(prior.get("2026-09-29")).toMatchObject({ count: 1, minutes: 60, outgoing: ["Reading"], incoming: [], doing: [] });
  expect(prior.get("2026-09-30")).toMatchObject({ count: 1, incoming: ["Reading"], outgoing: ["Reading"] });
  expect(trackingDays([old], day, null, now).get(day)).toMatchObject({ count: 1, minutes: 0, incoming: ["Reading"], doing: ["Reading"] });
  expect(trackingDays([old], day, null, now, day).get(day)?.entries).toMatchObject([{ kind: "doing", startMinutes: 0, role: "end-stub" }]);
  const closed = { ...old, end_at: at(day, 0) };
  expect(trackingDays([closed], day, null, now).size).toBe(0);
  expect(trackingDays([closed], "2026-09-01", null, now).get("2026-09-30")?.outgoing).toEqual([]);
});

test("rings fill inside out, the tip advances past two, overflow uses separate tolerances", () => {
  const progress = (value: number) => goalProgress(value, 10, "duration");
  expect(progress(0).laps).toEqual([]);
  expect(progress(5).laps).toEqual([0.5]);
  expect(progress(10).laps).toEqual([1]);
  expect(progress(17).laps).toEqual([1, 0.7]);
  expect(progress(20)).toEqual({ extra: "", laps: [1, 1], turn: 0 });
  expect(progress(23).extra).toBe("");
  expect(progress(24).extra).toBe("+");
  expect(progress(30).extra).toBe("+1");
  expect(progress(40).extra).toBe("+2");
  expect(progress(55)).toEqual({ extra: "+3", laps: [1, 1], turn: 0.5 });
  expect(goalProgress(20, 10, "count").extra).toBe("");
  expect(goalProgress(21, 10, "count").extra).toBe("+");
  expect(goalProgress(30, 10, "count").extra).toBe("+1");
  expect(goalProgress(55, 10, "count").extra).toBe("+3");
});
