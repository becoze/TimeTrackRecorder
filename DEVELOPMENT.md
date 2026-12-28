# TimeTrackRecorder developer guide

[TimeTrackRecorder](./README.md) uses Vue 3 and TypeScript for the interface, Tauri 2 and Rust for the desktop window, and SQLite for local storage.

## Run from source
1. [Microsoft C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/).** Click **Download Build Tools** and open the installer. Tick **Desktop development with C++**, then click **Install**.
2. Rust
3. Node.js 24
4. Microsoft Edge WebView2. usually already installed.

Check that Node.js, npm and Rust are ready
```bat
node --version
npm --version
cargo --version
rustup show active-toolchain
```

### Start the desktop app

Clone this repository or download and extract it. In File Explorer, open the folder containing [package.json](./package.json). Click the address bar, type `cmd` and press **Enter**. Run the first command, wait for it to finish, then run the second.

```bat
npm install
npm run tauri dev
```

Tauri starts Vite on port 1420, compiles the Rust code and opens the desktop window. The first build can take a few minutes. Running `npm run dev` alone starts only Vite. The app needs Tauri to open its database.

The development build uses the normal local database, `timetrack.db`. Find its path in **Settings** under **Database**. Use the tests or the screenshot tools below for sample data.

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install the project's dependencies. |
| `npm run tauri dev` | Start the Vite development server and the Rust desktop app. |
| `npm run tauri build` | Build the desktop app and its installer. |
| `npm test` | Run the Vitest unit tests. Database tests use SQLite in memory. |
| `npm run check` | Run the [checks required before each commit](#checks-before-committing). |
| `npm run capture` / `npm run capture:diff` | Take screenshots of a fixed sample day or compare them with the reference images. |

On Windows, `npm run capture` starts a separate copy of the app with its own database and writes images to `.capture/current/`. The comparison command needs reference images kept outside this repository. You can take screenshots without them.

## Checks before committing

Run `npm run check` before each commit. It runs these eight checks in order.

1. `vue-tsc --noEmit` and `tsc --noEmit -p tsconfig.node.json` check types in the app, tests, scripts and the Vite and Vitest configuration.
2. `vite build` compiles every Vue template. It catches errors the type checker can miss, such as a `v-if` and `v-else` sharing a key.
3. `npm run lint` runs ESLint with Sonar rules. Keep cognitive complexity at 15 or below and leave suppressions empty.
4. `npm run dup` uses jscpd to find duplicated code.
5. `npm run dead` uses Knip to find unused files, exports and dependencies.
6. `npm run coverage` runs the tests and measures coverage.
7. `npm run ratchet` checks coverage and duplication against [ratchet.json](./ratchet.json). For each measure, either the percentage or the count must hold or improve. It also limits hard-coded styles and icons.
8. `npm run audit:deps` checks shipped dependencies for high or critical security advisories.

The Rust tests run separately. Run `cargo test` from `src-tauri/` to include them.

## Architecture

```text
views/ + components/    Vue screens and controls for Home, Library and Settings
        │               including the canvases and editors
composables/            Stores such as useActivities, usePlans and useCategories
        │               plus the canvas shell, cameras and gestures
lib/                    TypeScript rules for timeline maths, canvas drawing,
        │               the tag tree, usage filters, review totals and motion
lib/db/ + lib/sync/     SQL reads and writes, JSON export and import
        │
Tauri                   SQLite through the SQL plugin, migrations, file dialogs,
                        file access, db_batch for writes and db_backup for backups
```

- Components read and change data through stores. Keep direct database access in `lib/db/`.
- Use one store per table. After a write, update the store from the returned rows without reloading the whole list.
- Keep multi-row writes in one transaction through `db_batch`. All changes succeed together or the database rolls them back. An import calls `db_backup` before starting that transaction.
- Keep product rules in `lib/` as plain TypeScript so tests can exercise them without running Vue.

## Folder guide

| Folder | What to look for |
|---|---|
| [`src/app/`](./src/app/) | App shell and router. |
| [`src/views/`](./src/views/) | The Vue view for each screen. |
| [`src/components/`](./src/components/) | `Timeline/` for the canvases, day rail and month picker. `Editor/`, `Library/`, `Review/` and `filter/` for their respective features. Shared controls in `ui/` include `TagPicker`, `SegmentControl`, `PopoverShell` and `SplitPane`. |
| [`src/composables/`](./src/composables/) | Stores and behaviour shared between components. |
| [`src/lib/`](./src/lib/) | Timeline and drawing logic in `timeline/`, the tag tree in `categories/`, database access in `db/` and file exchange in `sync/`. |
| [`src/styles/`](./src/styles/) | Design tokens, base styles and reusable styles in `shared/`. |
| [`src-tauri/`](./src-tauri/) | Rust desktop shell, permissions, capabilities and SQL migrations in `src-tauri/migrations/`. |
| [`tests/`](./tests/) | Vitest tests. `tests/support/` includes the in-memory SQL plugin and canvas helpers. |
| [`scripts/`](./scripts/) | Screenshot capture and comparison, plus `ratchet.mjs` for checking quality limits. |
