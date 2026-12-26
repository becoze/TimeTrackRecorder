/**
 * Parity fixture (V3.3 T31). Fills a copy of an app-created empty DB with fixed data,
 * using the app's own DB functions, so captures always show the same picture.
 *
 * In: CAPTURE_BASE (empty DB the app created; carries the Rust migration ledger).
 * Out: CAPTURE_OUT (.db) and CAPTURE_MANIFEST (.json: ids the capture script navigates to).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { expect, test } from "vitest";
import { exportSqlite, resetSqlite } from "../../tests/support/sqlPlugin";
import { initDb } from "../../src/lib/db/client";
import { setSetting } from "../../src/lib/db/settings";
import { createCategory } from "../../src/lib/db/categories";
import { createActivity, updateActivity } from "../../src/lib/db/activities";
import { createTemplate, updateTemplate } from "../../src/lib/db/templates";
import { createGroup, insertMember, updateGroupName } from "../../src/lib/db/groups";
import { createPlan } from "../../tests/support/plans";
import { localDateMinutesToUtcIso } from "../../src/lib/timeline/aoInterval";
import { DOING_END } from "../../src/lib/timeline/doing";

/** Fixed past day every capture shows (no now-line, no "today"). */
export const FIXTURE_DATE = "2026-09-15";
const NEXT_DATE = "2026-09-16";
/** The frozen "today" (capture.mjs FROZEN_NOW, 12:00): a running Doing shows its end on the now line. */
const TODAY = "2026-10-01";
/** Turned Lines (V3.4 T62): a day no older scene shows, and one after today (washed). */
const TURN_DATE = "2026-09-22";
const TURN_NEXT = "2026-09-23";
const FUTURE_DATE = "2026-10-05";
const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return localDateMinutesToUtcIso(date, h * 60 + m);
};

test("build capture fixture", async () => {
  const base = process.env.CAPTURE_BASE;
  const out = process.env.CAPTURE_OUT;
  const manifest = process.env.CAPTURE_MANIFEST;
  if (!base || !out || !manifest) throw new Error("CAPTURE_BASE, CAPTURE_OUT and CAPTURE_MANIFEST are required");

  await resetSqlite(new Uint8Array(readFileSync(base)));
  await initDb(); // the base DB was created by the app, so its schema is already there

  // Settings: instant motion so springs and load-ins don't vary between runs.
  await setSetting("reduce_animation", "on");
  await setSetting("right_click_exit", "on");
  await setSetting("create_method", "draw");

  // Tags: Work > Dev > Rust (grandchild), Health, Home.
  const work = await createCategory({ name: "Work", colour: "#4670F6" });
  const dev = await createCategory({ name: "Dev", colour: "#768BFD", parent_id: work.id });
  await createCategory({ name: "Rust", colour: "#A66FF0", parent_id: dev.id });
  const health = await createCategory({ name: "Health", colour: "#A0CE62" });
  await createCategory({ name: "Home", colour: "#F4B357" });

  const add = async (topic: string, colour: string, start: string, end: string, tags: number[] = [], note: string | null = null) => {
    const row = await createActivity({ topic, colour, start_at: start, end_at: end, note });
    if (tags.length) await updateActivity(row.id, { category_ids: tags });
    return row;
  };

  // The fixed day: junction, overlap (two lanes), Dot, overnight, a plan (washed colour).
  await add("Morning run", "#A0CE62", at(FIXTURE_DATE, "07:00"), at(FIXTURE_DATE, "08:00"), [health.id]);
  const deep = await add("Deep work", "#4670F6", at(FIXTURE_DATE, "08:00"), at(FIXTURE_DATE, "10:30"), [dev.id, work.id], "**Focus** on the parser\n\n- [ ] tests");
  await add("Standup", "#F4658C", at(FIXTURE_DATE, "09:00"), at(FIXTURE_DATE, "09:20"), [work.id]);
  await add("Lunch", "#F7D550", at(FIXTURE_DATE, "12:30"), at(FIXTURE_DATE, "12:30"));
  await add("Late reading", "#C540B5", at(FIXTURE_DATE, "21:00"), at(NEXT_DATE, "01:00"));
  const p1 = await add("Stretch", "#62E0C5", at(FIXTURE_DATE, "18:00"), at(FIXTURE_DATE, "18:30"));
  const p2 = await add("Cool down", "#84E2AE", at(FIXTURE_DATE, "18:30"), at(FIXTURE_DATE, "19:00"));
  await createPlan("Evening routine", at(FIXTURE_DATE, "18:00"), [p1.id, p2.id]);

  // A running Doing on the frozen today (V3.2 T51): no tags, so no other screen changes.
  const doing = await add("Writing", "#A66FF0", at(TODAY, "11:00"), DOING_END);

  // Turned Lines (V3.4 T62): each station in its own column, no tags (no usage screen changes).
  // The rows above are left unplaced, so the app's upgrade places them at boot, as on a real update.
  const turn = async (topic: string, colour: string, start: string, end: string, cols: [number, number], turnMin: number | null = null) => {
    const row = await createActivity({ topic, colour, start_at: start, end_at: end, start_col: cols[0], end_col: cols[1] });
    return turnMin == null ? row : updateActivity(row.id, { turn_min: turnMin });
  };
  const steep = await turn("Short bend", "#F4658C", at(TURN_DATE, "09:00"), at(TURN_DATE, "09:30"), [0, 2]); // too short for 45°
  await turn("Long bend", "#4670F6", at(TURN_DATE, "10:00"), at(TURN_DATE, "13:00"), [0, 1]);
  await turn("Early bend", "#A0CE62", at(TURN_DATE, "14:00"), at(TURN_DATE, "16:00"), [2, 0], 15);
  await turn("Night shift", "#C540B5", at(TURN_DATE, "22:00"), at(TURN_NEXT, "02:00"), [0, 2]); // bends at midnight
  await turn("Running turn", "#F7D550", at(TODAY, "10:00"), DOING_END, [2, 3], 60); // Doing, bend at 11:00 (in home-doing's view)
  const future = await turn("Future turn", "#62E0C5", at(FUTURE_DATE, "09:00"), at(FUTURE_DATE, "12:00"), [1, 0]);

  // Templates.
  const t1 = await createTemplate();
  await updateTemplate(t1.id, { topic: "Code review", category_ids: [dev.id], note: "Check tests first" });
  const t2 = await createTemplate();
  await updateTemplate(t2.id, { topic: "Walk", category_ids: [health.id] });

  // A group with a Dot, a Line and a multi-day member.
  const group = await createGroup();
  await updateGroupName(group.id, "Morning routine");
  await insertMember(group.id, { topic: "Wake", colour: "#F4B357", note: null, category_ids: [], offset_min: 6 * 60, duration_min: 0 });
  await insertMember(group.id, { topic: "Run", colour: "#A0CE62", note: null, category_ids: [health.id], offset_min: 7 * 60, duration_min: 60 });
  await insertMember(group.id, { topic: "Retreat", colour: "#768BFD", note: null, category_ids: [], offset_min: 20 * 60, duration_min: 14 * 60 });

  // Keep the extra history out of all other scenes.
  if (process.env.CAPTURE_TAG_USAGE === "1") {
    const pink = "#C540B5";
    const sample = await createCategory({ name: "Sample", colour: pink });
    const long = await createCategory({ name: "Long history", colour: "#A66FF0" });
    for (const [day, name, start, end, colour] of [
      ["09-28", "test", "15:25", "16:50", "#4670F6"],
      ["09-27", "Work", "08:40", "09:10", pink],
      ["09-23", "Work", "18:00", "18:30", pink],
      ["09-19", "Work", "16:50", "18:20", pink],
      ["09-08", "Work", "01:15", "03:40", pink],
      ["08-30", "1", "21:50", "23:00", "#AEBDC3"],
      ["08-30", "4", "20:40", "22:30", pink],
    ]) {
      await add(name, colour, at("2026-" + day, start), at("2026-" + day, end), [sample.id, long.id]);
    }
    await updateActivity(doing.id, { category_ids: [long.id] });
    const event = at(TODAY, "09:00");
    await add("Check in", "#A0CE62", event, event, [long.id]);
    await add("Review the quarterly design and project planning document together", pink,
      at("2026-09-30", "22:00"), at(TODAY, "01:00"), [long.id]);
    for (let i = 0; i < 100; i++) {
      const date = new Date(Date.UTC(2026, 7, 29 - i)).toISOString().slice(0, 10);
      await add("Session " + (i + 1), "#4670F6", at(date, "09:00"), at(date, "09:30"), [long.id]);
    }
  }

  writeFileSync(out, exportSqlite());
  writeFileSync(
    manifest,
    JSON.stringify(
      {
        date: FIXTURE_DATE,
        editorActivityId: deep.id,
        eveningActivityId: p1.id,
        groupId: group.id,
        today: TODAY,
        doingActivityId: doing.id,
        turnDate: TURN_DATE,
        turnActivityId: steep.id,
        futureDate: FUTURE_DATE,
        futureActivityId: future.id,
      },
      null,
      2,
    ),
  );
  expect(readFileSync(out).byteLength).toBeGreaterThan(0);
});
