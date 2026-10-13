import { describe, expect, test } from "vitest";
import { freshDb } from "./support/db";
import { getDb } from "../src/lib/db/client";
import { runBatch } from "../src/lib/db/batch";
import { failNextBatchAt } from "./support/tauriCore";

describe("test environment", () => {
  test("runs in Australia/Sydney, with DST", () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe("Australia/Sydney");
    expect(new Date(2026, 6, 1).getTimezoneOffset()).toBe(-600); // AEST, winter
    expect(new Date(2026, 0, 1).getTimezoneOffset()).toBe(-660); // AEDT, summer
  });

  test("DB seam runs the app schema on in-memory SQLite", async () => {
    await freshDb();
    const tables = await getDb().select<{ name: string }[]>(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    );
    expect(tables.map((t) => t.name)).toEqual(
      expect.arrayContaining([
        "activity_objects",
        "activity_object_categories",
        "app_settings",
        "categories",
        "group_template_member_categories",
        "group_template_members",
        "group_templates",
        "plan_instance_members",
        "plan_instances",
        "template_categories",
        "templates",
      ]),
    );
  });

  test("args bind by number, not by order of appearance", async () => {
    await freshDb();
    const db = getDb();
    await db.execute("INSERT INTO app_settings (key, value) VALUES ($1, $2)", ["k", "v1"]);
    await db.execute("UPDATE app_settings SET value = $2 WHERE key = $1", ["k", "v2"]);
    expect(await db.select("SELECT value FROM app_settings WHERE key = $1", ["k"])).toEqual([{ value: "v2" }]);
  });

  test("db_batch double is all-or-nothing, like the Rust command", async () => {
    await freshDb();
    const put = (v: string) => ({ sql: "INSERT INTO app_settings (key, value) VALUES ($1, $2)", args: [v, v] });
    await expect(runBatch([put("a"), { sql: "INSERT INTO nope VALUES (1)", args: [] }])).rejects.toThrow();
    failNextBatchAt(1);
    await expect(runBatch([put("b"), put("c")])).rejects.toThrow("injected failure");
    expect(await getDb().select("SELECT key FROM app_settings")).toEqual([]);
    await runBatch([put("d"), put("e")]);
    expect(await getDb().select("SELECT key FROM app_settings ORDER BY key")).toEqual([{ key: "d" }, { key: "e" }]);
  });
});
