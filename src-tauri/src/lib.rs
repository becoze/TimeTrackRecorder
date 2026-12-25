mod db_batch;

use tauri_plugin_sql::{Migration, MigrationKind};

fn migration(version: i64, description: &'static str, sql: &'static str) -> Migration {
    Migration {
        version,
        description,
        sql,
        kind: MigrationKind::Up,
    }
}

/// The schema's only home: one SQL file per version in `../migrations` (V3.3 T35).
/// sqlx stores a SHA-384 of each file in the database and refuses to start if a shipped
/// file changes, so never edit one: add a new version. `tests/db/migrations.test.ts` pins them.
pub fn migrations() -> Vec<Migration> {
    vec![
        migration(1, "create_categories", include_str!("../migrations/0001_create_categories.sql")),
        migration(2, "create_activity_objects", include_str!("../migrations/0002_create_activity_objects.sql")),
        migration(3, "create_templates", include_str!("../migrations/0003_create_templates.sql")),
        migration(4, "create_app_settings", include_str!("../migrations/0004_create_app_settings.sql")),
        migration(5, "idx_activity_objects_uuid", include_str!("../migrations/0005_idx_activity_objects_uuid.sql")),
        migration(6, "idx_activity_objects_date", include_str!("../migrations/0006_idx_activity_objects_date.sql")),
        migration(7, "idx_categories_uuid", include_str!("../migrations/0007_idx_categories_uuid.sql")),
        migration(8, "idx_templates_uuid", include_str!("../migrations/0008_idx_templates_uuid.sql")),
        migration(9, "drop_idx_activity_objects_date", include_str!("../migrations/0009_drop_idx_activity_objects_date.sql")),
        migration(10, "drop_activity_objects_for_utc_cutover", include_str!("../migrations/0010_drop_activity_objects_for_utc_cutover.sql")),
        migration(11, "create_activity_objects_start_at_end_at", include_str!("../migrations/0011_create_activity_objects_start_at_end_at.sql")),
        migration(12, "idx_activity_objects_uuid_v2", include_str!("../migrations/0012_idx_activity_objects_uuid_v2.sql")),
        migration(13, "idx_activity_objects_start_at", include_str!("../migrations/0013_idx_activity_objects_start_at.sql")),
        migration(14, "categories_parent_id", include_str!("../migrations/0014_categories_parent_id.sql")),
        migration(15, "categories_sort_order", include_str!("../migrations/0015_categories_sort_order.sql")),
        migration(16, "drop_idx_templates_uuid_for_t05", include_str!("../migrations/0016_drop_idx_templates_uuid_for_t05.sql")),
        migration(17, "drop_templates_for_t05", include_str!("../migrations/0017_drop_templates_for_t05.sql")),
        migration(18, "create_templates_t05", include_str!("../migrations/0018_create_templates_t05.sql")),
        migration(19, "idx_templates_uuid_t05", include_str!("../migrations/0019_idx_templates_uuid_t05.sql")),
        migration(20, "create_template_categories", include_str!("../migrations/0020_create_template_categories.sql")),
        migration(21, "idx_template_categories_category", include_str!("../migrations/0021_idx_template_categories_category.sql")),
        migration(22, "activity_object_categories", include_str!("../migrations/0022_activity_object_categories.sql")),
        migration(23, "group_templates", include_str!("../migrations/0023_group_templates.sql")),
        migration(24, "plan_instances", include_str!("../migrations/0024_plan_instances.sql")),
        migration(25, "retire_category_id", include_str!("../migrations/0025_retire_category_id.sql")),
        migration(26, "drop_schema_migrations", include_str!("../migrations/0026_drop_schema_migrations.sql")),
        migration(27, "line_columns", include_str!("../migrations/0027_line_columns.sql")),
        migration(28, "station_slots", include_str!("../migrations/0028_station_slots.sql")),
        migration(29, "template_duration", include_str!("../migrations/0029_template_duration.sql")),
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = migrations();

    tauri::Builder::default()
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

#[cfg(test)]
mod tests {
    use super::migrations;
    use sqlx::migrate::{Migration as SqlxMigration, MigrationType, Migrator};
    use sqlx::sqlite::SqlitePoolOptions;
    use std::borrow::Cow;

    /// The same list through sqlx's migrator, as tauri-plugin-sql runs it on load.
    fn migrator() -> Migrator {
        let list = migrations()
            .into_iter()
            .map(|m| {
                SqlxMigration::new(
                    m.version,
                    m.description.into(),
                    MigrationType::ReversibleUp,
                    m.sql.into(),
                    false,
                )
            })
            .collect::<Vec<_>>();
        Migrator {
            migrations: Cow::Owned(list),
            ignore_missing: false,
            locking: true,
            no_tx: false,
        }
    }

    #[tokio::test]
    async fn every_migration_applies_to_a_fresh_database_once() {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        migrator().run(&pool).await.unwrap();
        let tables: Vec<String> = sqlx::query_scalar(
            "SELECT name FROM sqlite_master WHERE type = 'table'
             AND name NOT LIKE 'sqlite_%' AND name != '_sqlx_migrations' ORDER BY name",
        )
        .fetch_all(&pool)
        .await
        .unwrap();
        assert_eq!(
            tables,
            [
                "activity_object_categories",
                "activity_objects",
                "app_settings",
                "categories",
                "group_template_member_categories",
                "group_template_members",
                "group_templates",
                "plan_instance_members",
                "plan_instances",
                "template_categories",
                "templates",
            ]
        );
        migrator().run(&pool).await.unwrap(); // already applied: a no-op
    }
}
