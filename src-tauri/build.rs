fn main() {
    // Every IPC surface is declared (V3.3 T39, QA-N9): the app's own commands get
    // `allow-db-batch` / `allow-db-backup`, granted in capabilities/default.json.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["db_batch", "db_backup"]),
    ))
    .expect("failed to run tauri-build");
}
