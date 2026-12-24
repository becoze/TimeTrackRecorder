import { expect, test } from "vitest";
import { freshDb } from "../support/db";
import { getDb } from "../../src/lib/db/client";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { useClockSkin } from "../../src/composables/useClockSkin";
import { CLOCK_SKINS } from "../../src/lib/review/clockSkin";

test("the six approved clock skins share a local preference, with Flip as the fallback", async () => {
  await freshDb();
  const choice = useClockSkin();
  expect(CLOCK_SKINS).toEqual(["Original", "Flip", "Tide", "Orbit", "Dot Matrix", "Turntable"]);
  await choice.load();
  expect(choice.value.value).toBe("Flip");
  await choice.set("Dot Matrix");
  expect(await getSetting("clock_skin")).toBe("Dot Matrix");
  expect(useClockSkin().value.value).toBe("Dot Matrix");
  await setSetting("clock_skin", "Flip A");
  await choice.load();
  expect(choice.value.value).toBe("Flip");
  await setSetting("clock_skin", "Turntable");
  await choice.load();
  expect(choice.value.value).toBe("Turntable");
  await getDb().execute("DROP TABLE app_settings");
  await expect(choice.set("Tide")).rejects.toThrow("app_settings");
  expect(choice.value.value).toBe("Turntable");
});
