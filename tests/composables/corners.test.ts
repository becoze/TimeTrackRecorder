// Corner mode (V3.2 T24): a setting that writes `data-corners` on <html>, which re-points the corner
// tokens. Tests run in Node, so a minimal <html> stands in before the module's watcher runs.
import { beforeEach, describe, expect, test, vi } from "vitest";

const html = vi.hoisted(() => {
  const root = { dataset: {} as Record<string, string> };
  // Vue's DOM runtime calls createElement once when it loads.
  (globalThis as unknown as { document: unknown }).document = { documentElement: root, createElement: () => ({}) };
  return root;
});

import { freshDb } from "../support/db";
import { getDb } from "../../src/lib/db/client";
import { getSetting, setSetting } from "../../src/lib/db/settings";
import { useCorners } from "../../src/composables/useCorners";

beforeEach(async () => {
  await freshDb();
});

describe("corner mode", () => {
  test("round before anything is stored; the attribute is set from the start", async () => {
    await useCorners().load();
    expect(useCorners().corners.value).toBe("round");
    expect(html.dataset.corners).toBe("round");
  });

  test("load reads the stored mode; anything unknown is round", async () => {
    await setSetting("corners", "squircle");
    await useCorners().load();
    expect(html.dataset.corners).toBe("squircle");
    await setSetting("corners", "bevel");
    await useCorners().load();
    expect(html.dataset.corners).toBe("round");
  });

  test("a save stores the mode; a failed save reverts the attribute and throws", async () => {
    const corners = useCorners();
    await corners.setCorners("squircle");
    expect(await getSetting("corners")).toBe("squircle");
    expect(html.dataset.corners).toBe("squircle");
    await getDb().execute("DROP TABLE app_settings");
    await expect(corners.setCorners("round")).rejects.toThrow("app_settings");
    expect(corners.corners.value).toBe("squircle");
    expect(html.dataset.corners).toBe("squircle");
  });
});
