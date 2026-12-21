# TimeTrackRecorder — Desktop

A local-first desktop time tracker. Activities sit on a vertical day timeline: a **Line** has a start and an end, a **Dot** marks a moment, and a **Doing** is a Line still running. The **Library** holds tags (a tree), templates and groups (reusable plans you build in a sandbox and insert into a day); **Settings** holds behaviour and data export / import. Everything is stored in a local SQLite file; nothing leaves the machine except the JSON files you export.

Built with Tauri 2 (Rust shell) + Vue 3 + TypeScript + SQLite. Full stack and tooling: [`../TTR-Design/V3/platforms/Desktop/tech-stack.md`](../TTR-Design/V3/platforms/Desktop/tech-stack.md).

## Requirements

- Node.js 24 and npm
- The Rust toolchain (`rustup`, stable), for the Tauri shell
- Microsoft WebView2 (Windows; usually already installed)

## Commands

| Command | What it does |
|---|---|
| `npm install` | Install dependencies |
| `npm run tauri dev` | Run the app (Vite dev server + the Rust shell) |
| `npm run tauri build` | Build the installer |
| `npm test` | Unit tests (Vitest; DB code runs on in-memory SQLite) |
| `npm run check` | **The quality gate** — run before every commit (below) |
| `npm run capture` / `npm run capture:diff` | Screenshot the app on a fixed fixture day / compare with the baseline (parity check) |

`npm run check` runs, in order:

1. `vue-tsc --noEmit` and `tsc --noEmit -p tsconfig.node.json` — types, including the Vite and Vitest configs
2. `vite build` — compiles every Vue template (catches compiler errors `vue-tsc` passes, such as two `v-if` / `v-else` branches with one key)
3. `npm run lint` — ESLint with Sonar rules (cognitive complexity ≤ 15); no suppressions
4. `npm run dup` — jscpd duplication
5. `npm run dead` — knip: unused files, exports and dependencies
6. `npm run coverage` — tests with coverage
7. `npm run ratchet` — coverage and duplication may not get worse (`ratchet.json`)
8. `npm run audit:deps` — no high-severity advisory in shipped dependencies

## Architecture

```
views/ + components/        Vue screens and widgets (Home, Library, Settings, the canvases, editors)
        │
composables/                stores and behaviour: one store per table (useActivities, usePlans,
        │                   useCategories, …), the canvas shell, cameras, gestures
        │
lib/                        plain TypeScript, no Vue: timeline maths and canvas paint (timeline/),
        │                   tag tree (categories/), usage filter, review summary, motion
        │
lib/db/   lib/sync/         SQL statements and reads; export / import bundle (JSON)
        │
Tauri                       SQL plugin (SQLite, migrations in src-tauri/migrations),
                            db_batch (atomic multi-statement writes + backup), dialog, fs
```

Rules the code keeps (details in the quality contract below): components talk to stores, never to `lib/db` directly; a store updates its own state from what a write returns (no reload after a write); every multi-row write is one atomic batch; product rules live in `lib` with tests.

| Folder | Holds |
|---|---|
| `src/app/` | App shell, router |
| `src/views/` | One file per screen |
| `src/components/` | `Timeline/` (canvases, day rail, month picker), `Editor/`, `Library/`, `filter/`, `ui/` (shared pieces: TagPicker, SegmentControl, PopoverShell, SplitPane) |
| `src/composables/` | Stores and reusable behaviour |
| `src/lib/` | Pure logic and the DB / sync layer |
| `src/styles/` | Design tokens, base styles, `shared/` style families |
| `src-tauri/` | Rust shell, capabilities, migrations |
| `tests/` | Vitest tests; `tests/support/` has the in-memory SQL plugin and canvas helpers |
| `scripts/` | Parity capture, ratchet |

## Design and process docs

- What the app does and how it looks, as built (the blueprint): [`../TTR-Design/V3/canon/INDEX.md`](../TTR-Design/V3/canon/INDEX.md)
- Quality contract (the rules above, one core per family, the gate): [`../TTR-Design/V3/platforms/Desktop/quality-contract.md`](../TTR-Design/V3/platforms/Desktop/quality-contract.md); the reasons behind its rules are in the personal skill `quality-of-code`
- Active task board: see [`../AGENTS.md`](../AGENTS.md) ("Source of truth")
