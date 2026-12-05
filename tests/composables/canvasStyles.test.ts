// Toolbar actions reaching a canvas (V3.4 T66, T67; CP-35, CP-36): a canvas's style runner runs by its
// history key while it is registered, and nothing runs once it has gone; each button keeps its last style.
import { beforeEach, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { registerStyles, runStyle, useLastStyle } from "../../src/composables/canvasStyles";

beforeEach(async () => {
  await freshDb();
});

test("a style runs by its canvas's key; an old unregister never removes a newer canvas's", () => {
  const ran: string[] = [];
  const first = registerStyles("home", (id) => ran.push(`first:${id}`));
  runStyle("home", "pack");
  const second = registerStyles("home", (id) => ran.push(`second:${id}`));
  first(); // the first canvas unmounting after the second mounted
  runStyle("home", "metro");
  runStyle("group:1", "dodge"); // no canvas under this key: nothing
  second();
  runStyle("home", "pack");
  expect(ran).toEqual(["first:pack", "second:metro"]);
});

test("each button keeps its last style, defaults Straight pack and Compact metro; a stored id of the other kind reads as the default (T67 Q18, Q20)", async () => {
  const sort = useLastStyle("sort");
  const curve = useLastStyle("curve");
  await Promise.all([sort.load(), curve.load()]);
  expect([sort.lastStyle.value, curve.lastStyle.value]).toEqual(["pack", "metro"]);
  await sort.setLastStyle("dodge");
  await setSetting("last_style_curve", "dodge"); // not a curve style
  await Promise.all([sort.load(), curve.load()]);
  expect([sort.lastStyle.value, curve.lastStyle.value, await getSetting("last_style_sort")]).toEqual(["dodge", "metro", "dodge"]);
});
