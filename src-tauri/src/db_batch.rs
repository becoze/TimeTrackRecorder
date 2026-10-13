//! Atomic writes and backups on the tauri-plugin-sql pool (V3.3 T33).
//!
//! The plugin runs each `execute` on any connection of its pool, so a `BEGIN`
//! sent from the web side is not a transaction. These commands borrow the same
//! pool and hold one connection for the whole batch.

use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::Value as JsonValue;
use sqlx::{query::Query, sqlite::SqliteArguments, Pool, Sqlite};
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_sql::{DbInstances, DbPool};

/// Backups kept next to the DB; older ones are deleted.
const KEEP_BACKUPS: usize = 5;
const BACKUP_PREFIX: &str = "timetrack.backup-";

/// One SQL write; `args` bind to `$1…$n`.
#[derive(Deserialize)]
pub struct Statement {
    sql: String,
    args: Vec<JsonValue>,
}

/// Binds the way tauri-plugin-sql's `execute` does, so a statement behaves the same on either path.
fn bind<'q>(
    mut query: Query<'q, Sqlite, SqliteArguments<'q>>,
    args: &'q [JsonValue],
) -> Query<'q, Sqlite, SqliteArguments<'q>> {
    for value in args {
        query = if value.is_null() {
            query.bind(None::<JsonValue>)
        } else if let Some(text) = value.as_str() {
            query.bind(text.to_owned())
        } else if let Some(number) = value.as_number() {
            query.bind(number.as_f64().unwrap_or_default())
        } else {
            query.bind(value.clone())
        };
    }
    query
}

/// Runs every statement in one transaction: all apply, or none (rolled back on drop).
pub async fn run_batch(pool: &Pool<Sqlite>, statements: &[Statement]) -> Result<(), sqlx::Error> {
    let mut tx = pool.begin().await?;
    for statement in statements {
        bind(sqlx::query(&statement.sql), &statement.args)
            .execute(&mut *tx)
            .await?;
    }
    tx.commit().await
}

/// Writes a consistent copy of the DB (WAL included) into `dir`, then keeps the newest backups.
pub async fn backup(pool: &Pool<Sqlite>, dir: &Path, stamp: &str) -> Result<PathBuf, String> {
    if stamp.is_empty() || !stamp.chars().all(|c| c.is_ascii_digit() || c == '-') {
        return Err(format!("invalid backup stamp: {stamp}"));
    }
    let path = dir.join(format!("{BACKUP_PREFIX}{stamp}.db"));
    if path.exists() {
        return Err(format!("backup already exists: {}", path.display()));
    }
    sqlx::query("VACUUM INTO $1")
        .bind(path.to_string_lossy().into_owned())
        .execute(pool)
        .await
        .map_err(|e| e.to_string())?;
    prune_backups(dir, KEEP_BACKUPS).map_err(|e| e.to_string())?;
    Ok(path)
}

/// Deletes all but the newest `keep` backups (stamps sort by time).
fn prune_backups(dir: &Path, keep: usize) -> std::io::Result<()> {
    let mut names: Vec<String> = std::fs::read_dir(dir)?
        .filter_map(|entry| entry.ok()?.file_name().into_string().ok())
        .filter(|name| name.starts_with(BACKUP_PREFIX) && name.ends_with(".db"))
        .collect();
    names.sort();
    let excess = names.len().saturating_sub(keep);
    for name in &names[..excess] {
        std::fs::remove_file(dir.join(name))?;
    }
    Ok(())
}

async fn pool_for(instances: &DbInstances, db: &str) -> Result<Pool<Sqlite>, String> {
    match instances.0.read().await.get(db) {
        Some(DbPool::Sqlite(pool)) => Ok(pool.clone()),
        _ => Err(format!("database not loaded: {db}")),
    }
}

#[tauri::command]
pub async fn db_batch(
    instances: State<'_, DbInstances>,
    db: String,
    statements: Vec<Statement>,
) -> Result<(), String> {
    let pool = pool_for(&instances, &db).await?;
    run_batch(&pool, &statements).await.map_err(|e| e.to_string())
}

/// Backs up the DB next to itself (the plugin keeps it in app_config_dir).
#[tauri::command]
pub async fn db_backup<R: Runtime>(
    app: AppHandle<R>,
    instances: State<'_, DbInstances>,
    db: String,
    stamp: String,
) -> Result<String, String> {
    let pool = pool_for(&instances, &db).await?;
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    backup(&pool, &dir, &stamp)
        .await
        .map(|path| path.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use sqlx::sqlite::SqlitePoolOptions;

    fn statement(sql: &str, args: Vec<JsonValue>) -> Statement {
        Statement { sql: sql.to_owned(), args }
    }

    async fn memory_pool() -> Pool<Sqlite> {
        let pool = SqlitePoolOptions::new()
            .max_connections(1)
            .connect("sqlite::memory:")
            .await
            .unwrap();
        sqlx::query("CREATE TABLE t (a INTEGER NOT NULL, b TEXT)")
            .execute(&pool)
            .await
            .unwrap();
        pool
    }

    async fn count(pool: &Pool<Sqlite>) -> i64 {
        sqlx::query_scalar("SELECT COUNT(*) FROM t").fetch_one(pool).await.unwrap()
    }

    #[tokio::test]
    async fn batch_commits_every_statement_and_binds_by_number() {
        let pool = memory_pool().await;
        run_batch(
            &pool,
            &[
                statement("INSERT INTO t (b, a) VALUES ($2, $1)", vec![json!(1), json!("x")]),
                statement("INSERT INTO t (a, b) VALUES ($1, $1 || '')", vec![json!(2)]),
            ],
        )
        .await
        .unwrap();
        let rows: Vec<(i64, String)> =
            sqlx::query_as("SELECT a, b FROM t ORDER BY a").fetch_all(&pool).await.unwrap();
        assert_eq!(rows, vec![(1, "x".to_owned()), (2, "2.0".to_owned())]);
    }

    #[tokio::test]
    async fn batch_rolls_back_everything_when_one_statement_fails() {
        let pool = memory_pool().await;
        let result = run_batch(
            &pool,
            &[
                statement("INSERT INTO t (a) VALUES ($1)", vec![json!(1)]),
                statement("INSERT INTO t (a) VALUES ($1)", vec![JsonValue::Null]),
            ],
        )
        .await;
        assert!(result.is_err());
        assert_eq!(count(&pool).await, 0);
    }

    #[tokio::test]
    async fn backup_snapshots_the_db_and_keeps_the_newest_five() {
        let dir = std::env::temp_dir().join(format!("ttr-t33-backup-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let url = format!("sqlite://{}?mode=rwc", dir.join("timetrack.db").display());
        let pool = SqlitePoolOptions::new().connect(&url).await.unwrap();
        sqlx::query("CREATE TABLE t (a INTEGER NOT NULL)").execute(&pool).await.unwrap();
        sqlx::query("INSERT INTO t (a) VALUES (7)").execute(&pool).await.unwrap();

        for i in 1..=7 {
            backup(&pool, &dir, &format!("20260101-00000{i}")).await.unwrap();
        }
        let mut names: Vec<String> = std::fs::read_dir(&dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .filter(|n| n.starts_with(BACKUP_PREFIX))
            .collect();
        names.sort();
        assert_eq!(names.first().unwrap(), "timetrack.backup-20260101-000003.db");
        assert_eq!(names.len(), 5);

        let copy = SqlitePoolOptions::new()
            .connect(&format!("sqlite://{}", dir.join(names.last().unwrap()).display()))
            .await
            .unwrap();
        let a: i64 = sqlx::query_scalar("SELECT a FROM t").fetch_one(&copy).await.unwrap();
        assert_eq!(a, 7);

        assert!(backup(&pool, &dir, "20260101-000007").await.is_err(), "same stamp twice");
        assert!(backup(&pool, &dir, "../escape").await.is_err(), "stamp is not a path");
        copy.close().await;
        pool.close().await;
        let _ = std::fs::remove_dir_all(&dir);
    }
}
