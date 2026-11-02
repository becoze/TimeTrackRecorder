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

  writeFileSync(out, exportSqlite());
  writeFileSync(
    manifest,
    JSON.stringify(
      { date: FIXTURE_DATE, editorActivityId: deep.id, eveningActivityId: p1.id, groupId: group.id, today: TODAY, doingActivityId: doing.id },
      null,
      2,
    ),
  );
  expect(readFileSync(out).byteLength).toBeGreaterThan(0);
});
