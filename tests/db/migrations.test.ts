// One schema (V3.3 T35): the Rust migration files are the only definition, and shipped ones never change.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { execSqlite, exportSqlite, resetSqlite } from "../support/sqlPlugin";
import { applyMigrations, migrationFiles } from "../support/migrations";
import initSqlJs from "sql.js";

/**
 * SHA-384 of every shipped migration file — what sqlx stores in `_sqlx_migrations.checksum`.
 * Versions 1–21 equal the checksums the pre-T35 app recorded (checked against its own database).
 * A changed byte here means the app would refuse to open existing databases: add a new version instead.
 */
const SHIPPED: Record<number, string> = {
  1: "ee8537509c2a70ed3fbafb045eb59898b1a6dd40885df6fe21e6b0d60821f2dc203c7bb841781a2894c92008696024e0",
  2: "05fe64dd146168f56e9b18136e47975dd50a2a798431119fe84e430f61743c9de9bd57161a14291c5228094ab94ae4af",
  3: "691107031b28f5f562f30ce387f7475ae7046b74e9919950dc87ec0c1874c0c8211cc4f549ce8d6098a2a5d06316615d",
  4: "cc4189b8b7b6e482b6febcae709a7353b76adc04d27433c3f97ba47d65421209c100e89384fa0fdd7af1942fa27e9a19",
  5: "bc699d3e171b54f1c14748e5e73db925fef5be9b32b5ce5aaf958a3116bd57f84b5759f5476fbe93faceb4d7c04a9e79",
  6: "329692b04fe8ae79a742df368005ad8ea271bced4c738db990abef180e91f87ad1e6f88cf74fa7815cac3570163ffdea",
  7: "1e4b00479fba0d555a66dee0371e9163d7ab4978a6dd65479e035227a0af8aaddbca8e152df238f5a65c5d6428030538",
  8: "0bf5185dce04ad386c0becef4eb133867a5557d235ce9ba52638a4d9d39a7dc0d974d6d40985005343994c71deb3a086",
  9: "423ba1f048a69bf32910e2e0f4a14a3129b0911ab25fc1683b343f3227d42d729a8d5173c74dbbd5df0fc05c16ba49a9",
  10: "b3ff19f9f6b054ef81afcf18a8a4ea03cda0dc2cb32039c2c0edf07413bc20194345c4ce20a438a894cdcfea7c819596",
  11: "84f75bddbfd3eff784dda75cac74517040c3a2bf0b8da5fc0def88b36663bdb82cdef0354118aab5ac5c0f25370aafb0",
  12: "24821b6ee253bb464afda44e6b136bb0316a35b82df5a1379bead838a0a9f259cc93886c974e56c7873dcefe4e93126e",
  13: "f09c8cddd4e7a3656146f89f61d0454bdee3596a2a99e0288a03bad5d4447741cb91603fa8b7cdbd8fa0fdebe8ac7d26",
  14: "2fc5e1cbdc2412dcb2875d443ceab832162ee45287c73c83213e106b8cdd0966d0d8e0efd3b70f228feaa86158a6780f",
  15: "b1608aa847df31f5e0af25a85064db238036ae231a191f81a8da1e8a792cceb51209572d5846d61691150c2a771f886f",
  16: "d47b3a3f403cb239fd7d6f5cf662c05df5e17d9f38699c977129dc5b685d79f37debb3abdb4e3717f6cdcd1571b0a2de",
  17: "ee14695952921536faff8aa4f49f4334ea228d1c99f651760d47d0e26b28cffc609a268fbd3635de7edff87a986b2e49",
  18: "7ed20a1b5786362ac25b58d0e8da0243fd188a45df61884cab5060177b43b30a1addd62abacadc03092ca616c4f69cf3",
  19: "3620131af0fcce1f5c4e878d4141dca2b113df6bf8aefa0bf7ef076739c47a7b4139235428d706aa3916f340a3e68c9e",
  20: "e6b122f9c012292749ba1c9f47e34b8478ae19ca123f2b2209be69f3a3ee7c78fe72fe18da1cb38c8bcb4cb9eac864ea",
  21: "60396335765530d3b21e33d08b2491ed89843d7240eb403dc3063cca967d0c5ef17cb7bb6b79f7e4631db3b11cc30ca7",
  22: "fe97ce86c7ef6b1828f51212f1da1acc34a8d65388906f4206ccee467268081cd9876ab14269a8784b10c06b8c3ea54b",
  23: "b4261b861e1113a182147c645379727a1864d6a29b798034ee50e6e189563af2ecf8df2ddb919480ea2419a5bc7d3c3c",
  24: "8a879a8f1b7fb929b2e86b8e6a505eccd22d9de83ba339d3ac4c8271549ce3648637b9e25e7637a139a49befa5182d72",
  25: "6c6ad9414e1d777e9bf1869236b30387c58dfdfbebd661c617d78b98218ea38be9dad7f19158b5ea20df9ff413319e4e",
  26: "31145fadf18fc012b633f351cd633ef90cec76153f3bfba354caf65f8b52dcf74f346fdc38fedb27bd9728cc5c6b75f0",
  27: "87f9c1ed5b70d5b9cd31938dc5b028132a4d49a26677bdf38c99cd6209964c7037b98da4fc1983f6106b66b896707cc4",
  28: "5de04b0145ab94b4d6f45fb0ca86355507902c70472ed8de9c86789c04d8c2da7d3091fefcd273318757db7b0753d6c0",
  29: "b4abdf275015f17d00062765c3bd6b504144c36819cb002ecda621a1d8eeac2dcd3d8bfa194b9a120ad308541401cff9",
};

describe("migration files", () => {
  test("shipped files never change (sqlx checksums)", () => {
    const actual = Object.fromEntries(
      migrationFiles().map((m) => [m.version, createHash("sha384").update(readFileSync(`src-tauri/migrations/${m.file}`)).digest("hex")]),
    );
    expect(actual).toEqual(SHIPPED);
  });

  test("every file is registered in lib.rs, in order, and nothing else is", () => {
    const lib = readFileSync("src-tauri/src/lib.rs", "utf8");
    const registered = [...lib.matchAll(/migration\((\d+), "([^"]+)", include_str!\("\.\.\/migrations\/([^"]+)"\)\)/g)].map((m) => [Number(m[1]), `${m[1].padStart(4, "0")}_${m[2]}.sql`, m[3]]);
    expect(registered).toEqual(migrationFiles().map((m) => [m.version, m.file, m.file]));
  });
});

type Db = InstanceType<Awaited<ReturnType<typeof initSqlJs>>["Database"]>;

/** Tables, columns, foreign keys and indexes — not the SQL text (whitespace differs between creators). */
function schemaOf(db: Db): Record<string, unknown> {
  const rows = (sql: string) => {
    const r = db.exec(sql)[0];
    return r ? r.values.map((v) => Object.fromEntries(r.columns.map((c, i) => [c, v[i]]))) : [];
  };
  const tables = rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map((t) => String(t.name));
  return Object.fromEntries(
    tables.map((t) => [
      t,
      {
        columns: rows(`PRAGMA table_info("${t}")`).map((c) => [c.name, c.type, c.notnull, c.dflt_value, c.pk]),
        foreignKeys: rows(`PRAGMA foreign_key_list("${t}")`).map((f) => [f.from, f.table, f.to]),
        indexes: rows(`PRAGMA index_list("${t}")`)
          .filter((i) => i.origin === "c")
          .map((i) => [i.name, i.unique, rows(`PRAGMA index_info("${String(i.name)}")`).map((c) => c.name)])
          .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
      },
    ]),
  );
}

async function open(bytes: Uint8Array): Promise<Db> {
  const SQL = await initSqlJs();
  return new SQL.Database(bytes);
}

const counts = (db: Db) =>
  Object.fromEntries(
    db.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")[0].values.map(([t]) => [
      t,
      db.exec(`SELECT COUNT(*) FROM "${String(t)}"`)[0].values[0][0],
    ]),
  );

describe("one schema (T35)", () => {
  const preT35 = () => new Uint8Array(readFileSync("tests/fixtures/pre-t35.db"));

  test("the test database rejects broken plan links before and after export and on reopen", async () => {
    const invalidLink = () =>
      execSqlite("INSERT INTO plan_instance_members (instance_id, activity_id, sort_order) VALUES (-1, -1, 0)");
    await resetSqlite();
    applyMigrations();
    expect(invalidLink).toThrow(/FOREIGN KEY constraint failed/);
    const bytes = exportSqlite();
    expect(invalidLink).toThrow(/FOREIGN KEY constraint failed/);
    await resetSqlite(bytes);
    expect(invalidLink).toThrow(/FOREIGN KEY constraint failed/);
  });

  test("a fresh DB and a DB from the pre-T35 app end with the same schema", async () => {
    await resetSqlite();
    applyMigrations();
    const fresh = schemaOf(await open(exportSqlite()));
    await resetSqlite(preT35());
    applyMigrations(21); // the ledger already holds 1–21
    const upgraded = schemaOf(await open(exportSqlite()));
    expect(upgraded).toEqual(fresh);
    expect(Object.keys(fresh)).not.toContain("schema_migrations");
  });

  test("upgrading keeps every row, empties the retired columns, and restores no removed tag (QA-N3)", async () => {
    const before = counts(await open(preT35()));
    await resetSqlite(preT35());
    applyMigrations(21);
    const db = await open(exportSqlite());
    const kept = Object.fromEntries(Object.entries(before).filter(([t]) => t !== "schema_migrations"));
    expect(counts(db)).toEqual(kept);
    expect(db.exec("SELECT COUNT(*) FROM activity_objects WHERE category_id IS NOT NULL UNION ALL SELECT COUNT(*) FROM templates WHERE category_id IS NOT NULL")[0].values).toEqual([[0], [0]]);
    // activity 2 and the template had a stale first-tag column and no join row: they stay untagged
    expect(db.exec("SELECT activity_id, category_id FROM activity_object_categories ORDER BY activity_id, sort_order")[0].values).toEqual([[1, 2], [1, 1]]);
    expect(db.exec("SELECT COUNT(*) FROM template_categories")[0].values).toEqual([[0]]);
    // V3.4 T62: old rows arrive unplaced; the app places them once on load
    expect(db.exec("SELECT COUNT(*) FROM activity_objects WHERE start_col IS NOT NULL OR end_col IS NOT NULL OR turn_min IS NOT NULL")[0].values).toEqual([[0]]);
    // V3.4 T69: every old row's stations sit in the centre slot
    expect(db.exec("SELECT COUNT(*) FROM activity_objects WHERE start_slot != 0 OR end_slot != 0 UNION ALL SELECT COUNT(*) FROM group_template_members WHERE start_slot != 0 OR end_slot != 0")[0].values).toEqual([[0], [0]]);
  });
});
