import type Database from "@tauri-apps/plugin-sql";
import schemaSql from "./schema.sql?raw";

interface MigrationRow {
  version: number;
}

interface TableRow {
  name: string;
}

interface ColumnRow {
  name: string;
}

const TEMPLATES_T05_DDL = `
CREATE TABLE templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  category_id INTEGER,
  colour TEXT NOT NULL,
  topic TEXT NOT NULL DEFAULT 'untitled',
  note TEXT,
  sort_order INTEGER,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (category_id) REFERENCES categories(id)
);
CREATE INDEX IF NOT EXISTS idx_templates_uuid ON templates(uuid);
`;

const AO_UTC_DDL = `
CREATE TABLE activity_objects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uuid TEXT NOT NULL UNIQUE,
  topic TEXT NOT NULL DEFAULT 'untitled',
  category_id INTEGER,
  colour TEXT,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL,
  note TEXT,
  parent_id INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT,
  FOREIGN KEY (category_id) REFERENCES categories(id),
  FOREIGN KEY (parent_id) REFERENCES activity_objects(id)
);
CREATE INDEX IF NOT EXISTS idx_activity_objects_uuid ON activity_objects(uuid);
CREATE INDEX IF NOT EXISTS idx_activity_objects_start_at ON activity_objects(start_at);
`;

/** Split SQL file into executable statements (sqlx runs one at a time). */
function splitStatements(sql: string): string[] {
  return sql
    .split(";")
    .map((part) =>
      part
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim(),
    )
    .filter((statement) => statement.length > 0);
}

async function activityObjectsNeedsUtcCutover(db: Database): Promise<boolean> {
  const tables = await db.select<TableRow[]>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'activity_objects'",
  );
  if (tables.length === 0) return false;
  const cols = await db.select<ColumnRow[]>(
    "PRAGMA table_info(activity_objects)",
  );
  const names = new Set(cols.map((c) => c.name));
  return names.has("date") || !names.has("start_at");
}

/** V3 T04: add categories.parent_id when missing (existing DBs). */
async function ensureCategoriesParentId(db: Database): Promise<void> {
  const tables = await db.select<TableRow[]>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'categories'",
  );
  if (tables.length === 0) return;
  const cols = await db.select<ColumnRow[]>(
    "PRAGMA table_info(categories)",
  );
  if (cols.some((c) => c.name === "parent_id")) return;
  await db.execute("ALTER TABLE categories ADD COLUMN parent_id INTEGER");
}

/** V3 T17: sibling order. Backfill with id when null. */
async function ensureCategoriesSortOrder(db: Database): Promise<void> {
  const tables = await db.select<TableRow[]>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'categories'",
  );
  if (tables.length === 0) return;
  const cols = await db.select<ColumnRow[]>("PRAGMA table_info(categories)");
  if (!cols.some((c) => c.name === "sort_order")) {
    await db.execute("ALTER TABLE categories ADD COLUMN sort_order INTEGER");
  }
  await db.execute(
    "UPDATE categories SET sort_order = id WHERE sort_order IS NULL",
  );
}

/** Many tags per AO. Backfill from activity_objects.category_id. */
async function ensureActivityObjectCategories(db: Database): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS activity_object_categories (
      activity_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      PRIMARY KEY (activity_id, category_id),
      FOREIGN KEY (activity_id) REFERENCES activity_objects(id),
      FOREIGN KEY (category_id) REFERENCES categories(id)
    )
  `);
  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_activity_object_categories_category
      ON activity_object_categories(category_id)
  `);
  await db.execute(`
    INSERT OR IGNORE INTO activity_object_categories
      (activity_id, category_id, sort_order)
    SELECT id, category_id, 1
    FROM activity_objects
    WHERE category_id IS NOT NULL
  `);
}

/** Many tags per template. Backfill from templates.category_id. */
async function ensureTemplateCategories(db: Database): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS template_categories (
      template_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      PRIMARY KEY (template_id, category_id),
      FOREIGN KEY (template_id) REFERENCES templates(id),
      FOREIGN KEY (category_id) REFERENCES categories(id)
    )
  `);
  await db.execute(`
    CREATE INDEX IF NOT EXISTS idx_template_categories_category
      ON template_categories(category_id)
  `);
  await db.execute(`
    INSERT OR IGNORE INTO template_categories
      (template_id, category_id, sort_order)
    SELECT id, category_id, 1
    FROM templates
    WHERE category_id IS NOT NULL
  `);
}

/** T07 group templates. Additive; no wipe of existing tables. */
async function ensureGroupTemplates(db: Database): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS group_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL DEFAULT 'untitled',
      sort_order INTEGER,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS group_template_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT NOT NULL UNIQUE,
      group_id INTEGER NOT NULL,
      topic TEXT NOT NULL DEFAULT 'untitled',
      colour TEXT NOT NULL,
      note TEXT,
      offset_min REAL NOT NULL DEFAULT 0,
      duration_min REAL NOT NULL DEFAULT 0,
      sort_order INTEGER,
      updated_at TEXT NOT NULL,
      deleted_at TEXT,
      FOREIGN KEY (group_id) REFERENCES group_templates(id)
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS group_template_member_categories (
      member_id INTEGER NOT NULL,
      category_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      PRIMARY KEY (member_id, category_id),
      FOREIGN KEY (member_id) REFERENCES group_template_members(id),
      FOREIGN KEY (category_id) REFERENCES categories(id)
    )
  `);
  await db.execute(
    `CREATE INDEX IF NOT EXISTS idx_group_templates_uuid ON group_templates(uuid)`,
  );
  await db.execute(
    `CREATE INDEX IF NOT EXISTS idx_group_template_members_group
      ON group_template_members(group_id)`,
  );
  await db.execute(
    `CREATE INDEX IF NOT EXISTS idx_group_template_member_categories_category
      ON group_template_member_categories(category_id)`,
  );
}

/** T08: locked Home copies of a group template. Additive. No wipe. */
async function ensurePlanInstances(db: Database): Promise<void> {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS plan_instances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uuid TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      origin_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      deleted_at TEXT
    )
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS plan_instance_members (
      instance_id INTEGER NOT NULL,
      activity_id INTEGER NOT NULL,
      sort_order INTEGER NOT NULL,
      PRIMARY KEY (instance_id, activity_id),
      FOREIGN KEY (instance_id) REFERENCES plan_instances(id),
      FOREIGN KEY (activity_id) REFERENCES activity_objects(id)
    )
  `);
  await db.execute(
    `CREATE INDEX IF NOT EXISTS idx_plan_instances_uuid ON plan_instances(uuid)`,
  );
  await db.execute(
    `CREATE INDEX IF NOT EXISTS idx_plan_instance_members_activity
      ON plan_instance_members(activity_id)`,
  );
}

async function templatesNeedT05Cutover(db: Database): Promise<boolean> {
  const tables = await db.select<TableRow[]>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'templates'",
  );
  if (tables.length === 0) return true;
  const cols = await db.select<ColumnRow[]>("PRAGMA table_info(templates)");
  const names = new Set(cols.map((c) => c.name));
  return names.has("name") || !names.has("sort_order");
}

async function cutoverTemplatesT05(db: Database): Promise<void> {
  await db.execute("DROP INDEX IF EXISTS idx_templates_uuid");
  await db.execute("DROP TABLE IF EXISTS templates");
  for (const statement of splitStatements(TEMPLATES_T05_DDL)) {
    await db.execute(statement);
  }
}

/** DROP+recreate activity_objects for start_at/end_at UTC (no row copy). */
async function cutoverActivityObjectsToUtc(db: Database): Promise<void> {
  await db.execute("DROP INDEX IF EXISTS idx_activity_objects_date");
  await db.execute("DROP TABLE IF EXISTS activity_objects");
  for (const statement of splitStatements(AO_UTC_DDL)) {
    await db.execute(statement);
  }
}

/**
 * Ensure V2 tables exist. Prefer Rust preload migrations; this runner is
 * idempotent backup + schema_migrations bookkeeping for the frontend.
 * V2.2 T03: wipe-recreate AO table when old date/time columns are present.
 */
export async function runMigrations(db: Database): Promise<void> {
  const existing = await db.select<TableRow[]>(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'activity_objects'",
  );

  if (existing.length === 0) {
    for (const statement of splitStatements(schemaSql)) {
      await db.execute(statement);
    }
  } else if (await activityObjectsNeedsUtcCutover(db)) {
    await cutoverActivityObjectsToUtc(db);
  }

  await ensureCategoriesParentId(db);
  await ensureCategoriesSortOrder(db);
  await ensureActivityObjectCategories(db);
  if (await templatesNeedT05Cutover(db)) {
    await cutoverTemplatesT05(db);
  }
  await ensureTemplateCategories(db);
  await ensureGroupTemplates(db);
  await ensurePlanInstances(db);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      description TEXT NOT NULL,
      applied_at TEXT NOT NULL
    )
  `);

  const applied = await db.select<MigrationRow[]>(
    "SELECT version FROM schema_migrations ORDER BY version ASC",
  );
  const appliedVersions = new Set(applied.map((row) => row.version));

  const bookkeeping: { version: number; description: string }[] = [
    { version: 1, description: "create_initial_tables" },
    { version: 2, description: "activity_objects_start_at_end_at_utc" },
    { version: 3, description: "templates_t05_drop_name" },
    { version: 4, description: "template_categories_join" },
    { version: 5, description: "group_templates_t07" },
    { version: 6, description: "plan_instances_t08" },
  ];

  for (const migration of bookkeeping) {
    if (appliedVersions.has(migration.version)) {
      continue;
    }
    await db.execute(
      "INSERT INTO schema_migrations (version, description, applied_at) VALUES ($1, $2, $3)",
      [migration.version, migration.description, new Date().toISOString()],
    );
  }
}
