// Toolbar actions reaching a canvas (V3.4 T66, T67; CP-35 – CP-37): a canvas's runner runs and previews by
// its history key while it is registered, and nothing runs once it has gone; each button keeps its last
// style; the switch reads the canvas's own preview (T67 CHK-4).
import { beforeEach, expect, test } from "vitest";
import { freshDb } from "../support/db";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { previewOf, registerStyles, runStyle, setStylePreview, useLastStyle } from "../../src/composables/canvasStyles";
import type { StyleId } from "../../src/lib/timeline/canvasStyles";

beforeEach(async () => {
  await freshDb();
});

/** A canvas's runner that logs what it was asked and keeps its own preview, as the shell does (a run ends it). */
const canvas = (name: string, log: string[]) => {
  let shown: StyleId | null = null;
  return {
    run: (id: StyleId) => {
      shown = null;
      log.push(`${name}:${id}`);
    },
    preview: (id: StyleId | null) => {
      shown = id;
      log.push(`${name}:preview ${id}`);
    },
    previewed: () => shown,
    /** The canvas ending its preview on its own (an origin move, CHK-2). */
    drop: () => {
      shown = null;
    },
  };
};

test("a style runs by its canvas's key; an old unregister never removes a newer canvas's", () => {
  const ran: string[] = [];
  const first = registerStyles("home", canvas("first", ran));
  runStyle("home", "pack");
  const second = registerStyles("home", canvas("second", ran));
  first(); // the first canvas unmounting after the second mounted
  runStyle("home", "metro");
  runStyle("group:1", "dodge"); // no canvas under this key: nothing
  second();
  runStyle("home", "pack");
  expect(ran).toEqual(["first:pack", "second:metro"]);
});

test("the switch reads the canvas's preview: another style, a run, the canvas ending it, or the canvas leaving (T67 Q23, Q31, CHK-4)", () => {
  const log: string[] = [];
  const home = canvas("home", log);
  const unregister = registerStyles("home", home);
  setStylePreview("home", "pack");
  expect(previewOf("home")).toBe("pack");
  setStylePreview("home", "dodge"); // one at a time
  expect(previewOf("home")).toBe("dodge");
  runStyle("home", "metro");
  expect(previewOf("home")).toBeNull();
  setStylePreview("home", "pack");
  home.drop();
  expect(previewOf("home")).toBeNull();
  setStylePreview("home", "pack");
  unregister();
  expect(previewOf("home")).toBeNull();
  setStylePreview("home", "pack"); // no canvas: nothing shows
  expect(previewOf("home")).toBeNull();
  expect(log).toEqual(["home:preview pack", "home:preview dodge", "home:metro", "home:preview pack", "home:preview pack"]);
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
