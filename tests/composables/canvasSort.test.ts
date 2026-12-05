// Toolbar actions reaching a canvas (V3.4 T66, CP-35): a canvas's Sort runs by its history key while
// it is registered, and nothing runs once it has gone.
import { expect, test } from "vitest";
import { registerSort, runSort, type SortScope } from "../../src/composables/canvasSort";

test("a Sort runs by its canvas's key; an old unregister never removes a newer canvas's", () => {
  const ran: string[] = [];
  const first = registerSort("home", (scope: SortScope) => ran.push(`first:${scope}`));
  runSort("home", "day");
  const second = registerSort("home", (scope) => ran.push(`second:${scope}`));
  first(); // the first canvas unmounting after the second mounted
  runSort("home", "screen");
  runSort("group:1", "day"); // no canvas under this key: nothing
  second();
  runSort("home", "day");
  expect(ran).toEqual(["first:day", "second:screen"]);
});
