mod db_batch;

use tauri_plugin_sql::{Migration, MigrationKind};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // One statement per Migration — sqlx runs a single statement per version.
    // Keep aligned with ../../src/lib/db/schema.sql
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_categories",
            sql: "CREATE TABLE categories (id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT NOT NULL UNIQUE, name TEXT NOT NULL, colour TEXT, updated_at TEXT NOT NULL, deleted_at TEXT);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_activity_objects",
            sql: "CREATE TABLE activity_objects (id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT NOT NULL UNIQUE, date TEXT NOT NULL, topic TEXT NOT NULL DEFAULT 'untitled', category_id INTEGER, colour TEXT, start_time TEXT NOT NULL, end_time TEXT NOT NULL, note TEXT, parent_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, FOREIGN KEY (category_id) REFERENCES categories(id), FOREIGN KEY (parent_id) REFERENCES activity_objects(id));",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "create_templates",
            sql: "CREATE TABLE templates (id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT NOT NULL UNIQUE, name TEXT NOT NULL, category_id INTEGER, colour TEXT, topic TEXT, note TEXT, updated_at TEXT NOT NULL, deleted_at TEXT, FOREIGN KEY (category_id) REFERENCES categories(id));",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "create_app_settings",
            sql: "CREATE TABLE app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "idx_activity_objects_uuid",
            sql: "CREATE INDEX idx_activity_objects_uuid ON activity_objects(uuid);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "idx_activity_objects_date",
            sql: "CREATE INDEX idx_activity_objects_date ON activity_objects(date);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "idx_categories_uuid",
            sql: "CREATE INDEX idx_categories_uuid ON categories(uuid);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "idx_templates_uuid",
            sql: "CREATE INDEX idx_templates_uuid ON templates(uuid);",
            kind: MigrationKind::Up,
        },
        // V2.2 T03: wipe-recreate AOs as UTC start_at/end_at (no row migration).
        // One statement per Migration (sqlx).
        Migration {
            version: 9,
            description: "drop_idx_activity_objects_date",
            sql: "DROP INDEX IF EXISTS idx_activity_objects_date;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "drop_activity_objects_for_utc_cutover",
            sql: "DROP TABLE IF EXISTS activity_objects;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "create_activity_objects_start_at_end_at",
            sql: "CREATE TABLE activity_objects (id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT NOT NULL UNIQUE, topic TEXT NOT NULL DEFAULT 'untitled', category_id INTEGER, colour TEXT, start_at TEXT NOT NULL, end_at TEXT NOT NULL, note TEXT, parent_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, deleted_at TEXT, FOREIGN KEY (category_id) REFERENCES categories(id), FOREIGN KEY (parent_id) REFERENCES activity_objects(id));",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "idx_activity_objects_uuid_v2",
            sql: "CREATE INDEX IF NOT EXISTS idx_activity_objects_uuid ON activity_objects(uuid);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "idx_activity_objects_start_at",
            sql: "CREATE INDEX IF NOT EXISTS idx_activity_objects_start_at ON activity_objects(start_at);",
            kind: MigrationKind::Up,
        },
        // V3 T04: two-level category nest. NULL parent_id = root.
        Migration {
            version: 14,
            description: "categories_parent_id",
            sql: "ALTER TABLE categories ADD COLUMN parent_id INTEGER;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 15,
            description: "categories_sort_order",
            sql: "ALTER TABLE categories ADD COLUMN sort_order INTEGER;",
            kind: MigrationKind::Up,
        },
        // V3 T05: wipe-recreate templates (drop name; topic/colour required; sort_order).
        Migration {
            version: 16,
            description: "drop_idx_templates_uuid_for_t05",
            sql: "DROP INDEX IF EXISTS idx_templates_uuid;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 17,
            description: "drop_templates_for_t05",
            sql: "DROP TABLE IF EXISTS templates;",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 18,
            description: "create_templates_t05",
            sql: "CREATE TABLE templates (id INTEGER PRIMARY KEY AUTOINCREMENT, uuid TEXT NOT NULL UNIQUE, category_id INTEGER, colour TEXT NOT NULL, topic TEXT NOT NULL DEFAULT 'untitled', note TEXT, sort_order INTEGER, updated_at TEXT NOT NULL, deleted_at TEXT, FOREIGN KEY (category_id) REFERENCES categories(id));",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 19,
            description: "idx_templates_uuid_t05",
            sql: "CREATE INDEX IF NOT EXISTS idx_templates_uuid ON templates(uuid);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 20,
            description: "create_template_categories",
            sql: "CREATE TABLE IF NOT EXISTS template_categories (template_id INTEGER NOT NULL, category_id INTEGER NOT NULL, sort_order INTEGER NOT NULL, PRIMARY KEY (template_id, category_id), FOREIGN KEY (template_id) REFERENCES templates(id), FOREIGN KEY (category_id) REFERENCES categories(id));",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 21,
            description: "idx_template_categories_category",
            sql: "CREATE INDEX IF NOT EXISTS idx_template_categories_category ON template_categories(category_id);",
            kind: MigrationKind::Up,
        },
    ];

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:timetrack.db", migrations)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![db_batch::db_batch, db_batch::db_backup])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
