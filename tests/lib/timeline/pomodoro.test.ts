import { expect, test } from "vitest";
import { buildPomodoroRows } from "../../../src/lib/timeline/planMath";
import { chooseTemplate, generate, restoreSetup } from "../../../src/lib/timeline/pomodoro";
import type { Category, Template } from "../../../src/lib/models/types";

const tags = [{ uuid: "tag", id: 3 }] as Category[];
const tpl = { uuid: "a", topic: "Write", colour: "#cc00aa", note: "Chapter", category_ids: [3], duration_min: 30 } as Template;

test("incomplete settings reset safely and invalid entries do not generate", () => {
  const draft = restoreSetup("{}", [], []);
  expect(restoreSetup("!", [], [])).toEqual(draft);
  chooseTemplate(draft.focus, { ...tpl, duration_min: null }, []);
  expect(draft.focus).toMatchObject({ tags: [], minutes: 25 });
  draft.focus.topic = " ";
  expect(generate(draft, 0, []).rows).toEqual([]);
  expect(buildPomodoroRows({ focusTopic: "F", breakTopic: "B", focusColour: "", breakColour: "",
    workMin: 1, breakMin: 0, cycles: Infinity, lastBreak: false }, 0)).toEqual([]);
});

test("the last successful setup follows its Template and falls back to the saved copy", () => {
  const draft = restoreSetup("", [], tags);
  chooseTemplate(draft.focus, tpl, tags);
  expect(draft.focus.minutes).toBe(30);
  const raw = JSON.stringify(draft);
  const fresh = restoreSetup(raw, [{ ...tpl, topic: "Edit", duration_min: 12 }], tags);
  expect(fresh.focus).toMatchObject({ topic: "Edit", minutes: 12 });
  const missing = restoreSetup(raw, [], tags);
  expect(missing.focus.source).toBe("");
  expect(generate(missing, 60, tags).rows[0]).toMatchObject({ offset_min: 60, note: "Chapter", category_ids: [3], topic: "Write" });
  expect(generate(missing, 0, []).rows[0].category_ids).toEqual([]);
  fresh.focus.manual = true;
  chooseTemplate(fresh.focus, tpl, tags);
  expect(fresh.focus.minutes).toBe(12);
});

test("long breaks replace every second break and inherit or override break details", () => {
  const draft = restoreSetup("", [], tags);
  Object.assign(draft, { longEnabled: true, every: 2, lastBreak: true });
  const rows = generate(draft, 15, tags).rows;
  expect(rows.map(r => r.duration_min)).toEqual([25, 5, 25, 15, 25, 5, 25, 15]);
  expect(rows[3]).toMatchObject({ topic: "Break", offset_min: 70 });
  chooseTemplate(draft.long, tpl, tags);
  const missing = restoreSetup(JSON.stringify(draft), [], tags);
  expect(generate(missing, 15, tags).rows[3]).toMatchObject({ topic: "Write", category_ids: [3] });
  chooseTemplate(missing.long, undefined, tags);
  expect(generate(missing, 15, tags).rows[3].topic).toBe("Break");
  draft.lastBreak = false;
  expect(generate(draft, 15, tags).rows[3]).toMatchObject({ topic: "Write", category_ids: [3], duration_min: 30 });
  expect(generate(draft, 15, tags).rows).toHaveLength(7);
  for (const offset of [-1, 0.5, 10000]) expect(generate(draft, offset, tags).rows).toEqual([]);
  draft.cycles = Infinity;
  expect(generate(draft, 0, tags).rows).toEqual([]);
});
