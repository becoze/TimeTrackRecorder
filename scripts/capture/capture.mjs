// Parity screenshots (V3.3 T31) — fix-plan §3 S20.
//
//   npm run capture -- --baseline   capture and save as the baseline (design refs/parity/)
//   npm run capture                 capture into .capture/current/
//   npm run capture:diff            capture, then pixel-compare with the baseline (exit 1 on any difference)
//   npm run capture:diff -- --only home,sandbox   only screens whose names start with these
//   npm run capture:grid            check every [data-grid] box against the grid at two window sizes
//                                   (V3.2 T25 Q9), with overlay screenshots in .capture/grid/
//
// Runs `tauri dev` under a separate identity (src-tauri/tauri.capture.json) so the app opens
// %APPDATA%\TimeTrackRecorder.Capture\timetrack.db — never the real DB. Drives the window
// over WebView2's DevTools port with playwright-core.
import { spawn, execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright-core";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

const ROOT = resolve(import.meta.dirname, "../..");
const WORK = join(ROOT, ".capture");
const BASELINE_DIR = resolve(ROOT, "../TTR-Design/V3/tracks/V3.3-qa-fix/refs/parity");
const APP_DIR = join(process.env.APPDATA ?? "", "TimeTrackRecorder.Capture");
const APP_DB = join(APP_DIR, "timetrack.db");
const CDP_PORT = 9333;
/** Own port (see tauri.capture.json) so captures can run beside a normal `npm run dev` on 1420. */
const DEV_URL = "http://localhost:1430";
const VIEWPORT = { width: 1280, height: 800 };
const SETTLE_MS = 2500;
/**
 * The app's "now" during a capture (V3.3 T46, decision E4): after the fixture day, so that day
 * stays in the past as before, and fixed, so nothing on screen depends on the real date — the
 * live clock, the countdown, the header date and Home's today-anchored day rail. Local time.
 */
const FROZEN_NOW = new Date(2026, 9, 1, 12, 0, 0);

/** Tools run as `node <entry.js>` (no shell, no PATH lookup). */
const TAURI_CLI = join(ROOT, "node_modules/@tauri-apps/cli/tauri.js");
const VITEST_CLI = join(ROOT, "node_modules/vitest/vitest.mjs");
const TASKKILL = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");

function readMode(argv) {
  if (argv.includes("--baseline")) return "baseline";
  if (argv.includes("--diff")) return "diff";
  if (argv.includes("--grid")) return "grid";
  return "capture";
}
const mode = readMode(process.argv.slice(2));

/** `--only home,sandbox`: capture and compare only screens whose names start with these. */
function readOnly(argv) {
  const i = argv.indexOf("--only");
  return i >= 0 && argv[i + 1] ? argv[i + 1].split(",") : null;
}
const only = readOnly(process.argv.slice(2));
const wanted = (name) => !only || only.some((prefix) => name.startsWith(prefix));

function log(msg) {
  console.log(`[capture] ${msg}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function removeDbFiles(path) {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true });
}

/** Fold any WAL content into the main file so sql.js (no WAL support) sees every row. */
function checkpoint(path) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
}

function startApp() {
  const child = spawn(process.execPath, [TAURI_CLI, "dev", "--config", "src-tauri/tauri.capture.json"], {
    cwd: ROOT,
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP_PORT}`,
      // Own build folder: a running `tauri dev` locks target/debug/ttr_desktop.exe.
      // Inside src-tauri/target/: git-ignored and outside Vite's file watcher.
      CARGO_TARGET_DIR: join(ROOT, "src-tauri", "target", "capture"),
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  return { child, output: () => output };
}

function stopApp(app) {
  try {
    execFileSync(TASKKILL, ["/pid", String(app.child.pid), "/T", "/F"], { stdio: "ignore" });
  } catch {
    /* already exited */
  }
}

async function waitForCdp(app, timeoutMs = 15 * 60_000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (res.ok) return;
    } catch {
      /* not up yet (first run compiles Rust) */
    }
    if (app.child.exitCode != null) throw new Error(`tauri dev exited early:\n${app.output().slice(-3000)}`);
    await sleep(2000);
  }
  throw new Error("WebView2 DevTools port never opened");
}

async function connect() {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`);
  const page = browser.contexts()[0]?.pages()[0];
  if (!page) throw new Error("No app page over CDP");
  await page.setViewportSize(VIEWPORT);
  await page.emulateMedia({ reducedMotion: "reduce" });
  // Fixes Date only; timers and animation frames keep running. Applies from the next navigation.
  await page.clock.setFixedTime(FROZEN_NOW);
  // Always load fresh from the dev server: the webview cache once served a page from before
  // the CSP existed, without its header (T34).
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  return { browser, page };
}

/**
 * Record every Content Security Policy violation (V3.3 T34). The listener is injected over
 * DevTools on each navigation, so the CSP can't block it; console reports are a backup.
 */
async function watchCsp(page) {
  const violations = [];
  await page.exposeBinding("__ttrCspViolation", (_source, text) => violations.push(text));
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      window.__ttrCspViolation(`${e.effectiveDirective} blocked ${e.blockedURI || "(inline)"}`);
    });
  });
  page.on("console", (msg) => {
    if (msg.text().includes("Content Security Policy")) violations.push(`console: ${msg.text()}`);
  });
  return violations;
}

/**
 * Precondition for "no violations" to mean anything: the dev server sends the CSP, and the page
 * enforces it — a deliberately disallowed image must be reported (which also proves the listener).
 */
async function expectCspEnforced(page, violations) {
  const header = (await fetch(`${DEV_URL}/`)).headers.get("content-security-policy") ?? "";
  if (!header.includes("script-src 'self'")) throw new Error(`CSP not served (header: "${header}")`);
  await page.evaluate(() => {
    new Image().src = "https://csp-probe.invalid/probe.png";
  });
  await page.waitForTimeout(500);
  const probe = violations.findIndex((v) => v.includes("csp-probe.invalid"));
  if (probe < 0) throw new Error("CSP served but not enforced (the probe image was not blocked)");
  violations.splice(0, violations.length, ...violations.filter((v) => !v.includes("csp-probe.invalid")));
  log("CSP served and enforced");
}

/** True when the base DB's migration ledger holds every migration file (V3.4 T62: 0027 was the first since T35). */
function baseIsCurrent(base) {
  const files = readdirSync(join(ROOT, "src-tauri", "migrations")).filter((f) => /^\d{4}_.*\.sql$/.test(f));
  const db = new DatabaseSync(base);
  try {
    const row = db.prepare("SELECT MAX(version) AS v FROM _sqlx_migrations WHERE success = 1").get();
    return Number(row?.v ?? 0) >= files.length;
  } finally {
    db.close();
  }
}

/** Step 1 (once per schema): let the real app create an empty DB, so it carries the Rust migration ledger. */
async function ensureBase() {
  const base = join(WORK, "base.db");
  if (existsSync(base) && baseIsCurrent(base)) return base;
  if (existsSync(base)) log("base DB predates a migration; creating it again");
  log("creating base DB (first run builds the Rust app; this can take several minutes)");
  mkdirSync(APP_DIR, { recursive: true });
  removeDbFiles(APP_DB);
  const app = startApp();
  try {
    await waitForCdp(app);
    const { browser, page } = await connect();
    await page.waitForSelector("#app *", { timeout: 60_000 });
    await sleep(SETTLE_MS);
    await browser.close();
  } finally {
    stopApp(app);
  }
  await sleep(1500);
  copyFileSync(APP_DB, base);
  if (existsSync(APP_DB + "-wal")) copyFileSync(APP_DB + "-wal", base + "-wal");
  checkpoint(base);
  rmSync(base + "-wal", { force: true });
  rmSync(base + "-shm", { force: true });
  return base;
}

/** Step 2: fill a copy of the base with the fixture, using the app's own DB code (via vitest + sql.js). */
function buildFixture(base) {
  const out = join(WORK, "fixture.db");
  const manifest = join(WORK, "fixture.json");
  execFileSync(process.execPath, [VITEST_CLI, "run", "--config", "scripts/capture/vitest.fixture.config.ts"], {
    cwd: ROOT,
    stdio: "inherit",
    env: {
      ...process.env, CAPTURE_BASE: base, CAPTURE_OUT: out, CAPTURE_MANIFEST: manifest,
      CAPTURE_TAG_USAGE: only?.includes("tag-usage") ? "1" : "0",
    },
  });
  return { db: out, manifest: JSON.parse(readFileSync(manifest, "utf8")) };
}

async function settle(page) {
  await page.waitForLoadState("domcontentloaded");
  await sleep(SETTLE_MS);
}

const STABLE_POLL_MS = 500;
const STABLE_TRIES = 30;

async function frame(page) {
  return page.screenshot({ animations: "disabled" });
}

function samePixels(a, b) {
  const pa = PNG.sync.read(a);
  const pb = PNG.sync.read(b);
  if (pa.width !== pb.width || pa.height !== pb.height) return false;
  return pixelmatch(pa.data, pb.data, null, pa.width, pa.height, { threshold: 0 }) === 0;
}

/** Save the screen once two frames in a row are identical (a fixed wait proved unreliable). */
async function shot(page, dir, name) {
  if (!wanted(name)) return;
  let prev = await frame(page);
  for (let i = 0; i < STABLE_TRIES; i++) {
    await sleep(STABLE_POLL_MS);
    const next = await frame(page);
    if (samePixels(prev, next)) {
      writeFileSync(join(dir, `${name}.png`), next);
      log(`  ${name}.png`);
      return;
    }
    prev = next;
  }
  writeFileSync(join(dir, `${name}.png`), prev);
  log(`  ${name}.png (WARNING: never stable after ${(STABLE_TRIES * STABLE_POLL_MS) / 1000}s)`);
}

/** Header zoom buttons, one 5% step per click (Ctrl+wheel needs the pointer on the canvas). */
async function zoom(page, steps) {
  const button = page.locator(`button[title='${steps > 0 ? "Zoom in" : "Zoom out"}']`);
  for (let i = 0; i < Math.abs(steps); i++) {
    await button.click();
    await sleep(80);
  }
}

async function expectZoom(page, percent) {
  const label = await page.locator("button[title='Zoom presets']").innerText();
  if (label.trim() !== `${percent}%`) throw new Error(`zoom is ${label.trim()}, expected ${percent}%`);
}

/** Every block the note editor renders: heading, bold, list, tasks, links, quote. */
const NOTE_MARKDOWN = [
  "## Plan",
  "",
  "Ship **T34** today, then *rest*.",
  "",
  "- one item",
  "- [ ] check the CSP",
  "- [x] upgrade the editor",
  "",
  "See [Tauri](https://tauri.app) and https://v2.tauri.app",
  "",
  "> a quote",
].join("\n");

const CLOSE_EDITOR = "button[aria-label='Close editor']";

/**
 * Bring Home to the day and time of an activity, editor closed. The deep link is used only
 * to move the view: whether its editor stays open after the `?ao=` remount varied between
 * runs, so the editor is closed if present rather than relied on.
 *
 * Precondition: Home shows `date`. The deep link sometimes leaves Home on today (an app
 * race, QA-N2), so a miss is retried once with a warning, then fails loudly — never a diff.
 */
async function openHomeAt(page, activityId, date) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    await page.goto(`${DEV_URL}/?ao=${activityId}`);
    await page.waitForURL(`${DEV_URL}/`);
    await settle(page);
    if ((await page.locator(CLOSE_EDITOR).count()) > 0) await page.click(CLOSE_EDITOR);
    await page.locator(".activity-list").waitFor();
    const shown = (await page.locator(".date-label").innerText()).trim();
    if (shown === date) return;
    console.warn(`[capture] deep link left Home on ${shown}, not ${date} (QA-N2)${attempt === 1 ? "; retrying" : ""}`);
  }
  throw new Error(`Home did not open on the fixture day ${date}; re-run the capture (QA-N2)`);
}

/*
 * Gesture scenes (V3.3 T41): the draw ghost, manip indicator, precision chrome, hover handles
 * and the mini menu only paint while a pointer is down or over a block. Each scene opens a fresh
 * page, scrolls to a fixed time, holds the pointer, shoots, then cancels the gesture with a
 * pointercancel (no save), so the fixture stays as built.
 */

/** Canvas geometry (lib/timeline/canvasKit/metrics.ts, timeMath.ts, useTimelineViewport.ts). */
const DAY_VIEWPORTS_AT_100 = 6;
const DAYS_BEFORE = 400;
const laneSpineX = (lane) => 68 + 10 + 18 + lane * (56 + 8) + 14;
const hm = (hhmm) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
};

/** Remember the id of the last pointerdown, so the gesture can be cancelled with the same id. */
function trackPointerId(page) {
  return page.addInitScript(() => {
    document.addEventListener("pointerdown", (e) => (window.__ttrPointerId = e.pointerId), { capture: true });
  });
}

/**
 * Scroll a canvas so `topMinutes` sits at its top; returns `y(minutes)` → page Y and the canvas left.
 * Home counts minutes from the fixture day's midnight; Group from Day 1 00:00 below its spacer.
 */
async function placeCanvas(page, kind, topMinutes, date) {
  const g = await page.evaluate(
    ({ kind, topMinutes, date, dvp, before }) => {
      const el = document.querySelector(".canvas-scroll");
      const zoom = Number(document.querySelector("button[title='Zoom presets']").innerText.replace("%", ""));
      const vh = el.clientHeight;
      const dayH = vh * dvp * (zoom / 100);
      let base = vh / 2; // Group: the spacer above Day 1
      if (kind === "home") {
        const now = new Date();
        const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        const [y, m, d] = date.split("-").map(Number);
        const back = Math.round((today - Date.UTC(y, m - 1, d)) / 86_400_000);
        base = (back <= before ? before - back : before) * dayH; // origin = today − 400 (or the day − 400)
      }
      el.scrollTop = base + (topMinutes / 1440) * dayH;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, base, dayH, scrollTop: el.scrollTop };
    },
    { kind, topMinutes, date, dvp: DAY_VIEWPORTS_AT_100, before: DAYS_BEFORE },
  );
  await sleep(300);
  return {
    x: (lane) => g.left + laneSpineX(lane),
    y: (minutes) => g.top + g.base + (minutes / 1440) * g.dayH - g.scrollTop,
  };
}

async function holdAndDrag(page, from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 8 });
}

async function cancelGesture(page) {
  await page.evaluate((selector) => {
    const el = document.querySelector(selector);
    el.dispatchEvent(new PointerEvent("pointercancel", { pointerId: window.__ttrPointerId, bubbles: true }));
  }, ".canvas-scroll");
  await page.mouse.up();
}

async function pickCreateMethod(page, method) {
  await page.locator("[role='radiogroup'][aria-label='Create method'] button", { hasText: method }).click();
  await sleep(300);
}

/**
 * One screen: skipped unless `--only` names it; `run` sets the scene up and may return a
 * cleanup (cancel a held gesture) that runs after the shot.
 */
async function scene(page, dir, name, run) {
  if (!wanted(name)) return;
  const cleanup = await run();
  await shot(page, dir, name);
  if (cleanup) await cleanup();
}

/**
 * The undo history (V3.4 T63): two drops of the same activity, the second undone with Ctrl+Z, then the
 * panel opened: Start, an applied step (current) and an undone one. The cleanup jumps to Start, so
 * the fixture's values are as before for the scenes after it, and closes the panel.
 */
async function showHistory(page, from, to1, to2) {
  for (const to of [to1, to2]) {
    await holdAndDrag(page, from, to);
    await page.mouse.up();
    await sleep(600);
    from = to;
  }
  await page.mouse.move(from.x + 200, from.y);
  await page.keyboard.press("Control+z");
  await sleep(600);
  await page.locator("button[aria-label='Undo history']").click();
  await page.locator(".history-panel").waitFor();
  return async () => {
    await page.locator(".history-panel .row").first().click();
    await sleep(600);
    await page.locator("button[aria-label='Undo history']").click();
  };
}

/** Hold the left button on a rail's centre and drag it `dy` px (day-pick). */
async function holdOnRail(page, label, dy) {
  const box = await page.locator(`nav[aria-label='${label}']`).boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + dy, { steps: 8 });
  return () => page.mouse.up();
}

/** Click the rail day just below the focus (slot 4 of 7). */
async function clickRailDayBelow(page, label) {
  await page.locator(`nav[aria-label='${label}'] .day-rail__slot`).nth(4).locator("button").click();
}

/** Two days after the fixture day: a day picked from the month spiral. */
const CALENDAR_PICK_DATE = "2026-09-17";

async function openCalendar(page) {
  await page.locator(".day-rail__slot.is-focus button.day-rail__stamp-label").click();
  await page.locator(".msp__card.is-focus").waitFor();
}

/**
 * Home on the fixture day, 06:00 at the top: Deep work 08:00–10:30 in lane 0, Standup in lane 1;
 * lane 3 is empty. Pointer scenes run at 50% (the old 100%, V3.4 T60), about 06:00–14:00 visible,
 * as the sandbox's do; at 100% only about four hours show. Held pointers stay clear of the bottom
 * 48 px, where edge scroll would move the view (V3.4 T62: `home-draw` and `home-drag-midnight`
 * never settled at 100%).
 */
async function homeScenes(page, manifest, dir) {
  const open = async (topMinutes = hm("06:00"), percent = 100) => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    if (percent !== 100) {
      await zoom(page, (percent - 100) / 5);
      await expectZoom(page, percent);
    }
    return placeCanvas(page, "home", topMinutes, manifest.date);
  };
  /** A pointer scene: 50%, so its times fit the window. */
  const openPointer = (topMinutes = hm("06:00")) => open(topMinutes, 50);

  // Hover handles paint only on a Dot (paintHandles): Lunch at 12:30.
  await scene(page, dir, "home-hover", async () => {
    const c = await openPointer();
    await page.mouse.move(c.x(0), c.y(hm("12:30")));
  });
  await scene(page, dir, "home-select", async () => {
    const c = await openPointer();
    await page.mouse.click(c.x(0), c.y(hm("10:00")));
    await page.mouse.move(c.x(3), c.y(hm("13:00"))); // off the block, so only the selection shows
  });
  // The running Doing on the frozen today (V3.2 T51): start ring 11:00, end on the now line 12:00.
  const openDoing = async () => {
    await openHomeAt(page, manifest.doingActivityId, manifest.today);
    return placeCanvas(page, "home", hm("10:30"), manifest.today);
  };
  await scene(page, dir, "home-doing", async () => {
    const c = await openDoing();
    await page.mouse.move(c.x(3), c.y(hm("13:00")));
  });
  await scene(page, dir, "home-doing-select", async () => {
    const c = await openDoing();
    await page.mouse.click(c.x(0), c.y(hm("11:30")));
    await page.mouse.move(c.x(3), c.y(hm("13:00")));
  });
  // The Doing head turned along its Line (V3.4 T79): Writing's running end dragged from column 0 to 4,
  // its time held at now, then the editor closed so the head shows plain, the now line broken round it.
  // Undone afterwards.
  await scene(page, dir, "home-doing-turned", async () => {
    const c = await openDoing();
    await holdAndDrag(page, { x: c.x(0), y: c.y(hm("12:00")) }, { x: c.x(4), y: c.y(hm("12:00")) });
    await page.mouse.up();
    await sleep(600);
    await page.click(CLOSE_EDITOR);
    await page.mouse.move(c.x(3), c.y(hm("13:00")));
    return async () => {
      await page.keyboard.press("Control+z");
      await sleep(600);
    };
  });
  // Station menus (V3.4 T65): Deep work's end ring selected, both stations' menus (Auto), the label
  // slid aside; the running Doing's start selected, its end showing pause alone.
  await scene(page, dir, "home-station-menus", async () => {
    const c = await openPointer();
    await page.mouse.click(c.x(0), c.y(hm("10:30")));
    await page.mouse.move(c.x(4), c.y(hm("13:00")));
  });
  await scene(page, dir, "home-station-doing", async () => {
    const c = await openDoing();
    await page.mouse.click(c.x(0), c.y(hm("11:00")));
    await page.mouse.move(c.x(4), c.y(hm("13:00")));
  });
  // Junction mode (V3.4 T65 Q66): Morning run's end and Deep work's start at 08:00, double-clicked:
  // the toggle lit Red, a second Red ring round the junction, play greyed. Esc turns it off after.
  await scene(page, dir, "home-junction-mode", async () => {
    const c = await openPointer();
    await page.mouse.dblclick(c.x(0), c.y(hm("08:00")));
    await sleep(300);
    await page.mouse.move(c.x(4), c.y(hm("13:00")));
    return async () => {
      await page.keyboard.press("Escape");
      await sleep(300);
    };
  });
  // The join picker (V3.4 T65 Q34, Q94): Deep work's end clicked, its ghost Lines to the stations it
  // may join drawn out; Esc closes it after.
  await scene(page, dir, "home-join-picker", async () => {
    const c = await openPointer();
    await page.mouse.click(c.x(0), c.y(hm("10:30")));
    await sleep(500);
    await page.mouse.move(c.x(4), c.y(hm("13:00")));
    return async () => {
      await page.keyboard.press("Escape");
      await sleep(300);
    };
  });
  // A junction as a join target (V3.4 T76 Q2 – Q6): Standup's start clicked; Morning run's end and
  // Deep work's start meet at 08:00, one offer, landing in the right slot (the centre is Deep work's),
  // shown by the junction's Grey outline after the join and a Grey dot there. Esc closes it after.
  await scene(page, dir, "home-join-junction", async () => {
    const c = await openPointer();
    await page.mouse.click(c.x(1), c.y(hm("09:00")));
    await sleep(700);
    await page.mouse.move(c.x(4), c.y(hm("13:00")));
    return async () => {
      await page.keyboard.press("Escape");
      await sleep(300);
    };
  });
  // The confirm bubble (V3.4 T76 Q7, Q9, Q10): the junction's ghost pressed where it runs up the right
  // slot: "Confirm join", how far, the Ink tick, the cross; at rest after its opening.
  await scene(page, dir, "home-join-bubble", async () => {
    const c = await openPointer();
    await page.mouse.click(c.x(1), c.y(hm("09:00")));
    await sleep(700);
    await page.mouse.click(c.x(0) + 9.5, c.y(hm("08:20")));
    await sleep(800);
    return async () => {
      await page.keyboard.press("Escape");
      await sleep(300);
      await page.keyboard.press("Escape");
      await sleep(300);
    };
  });
  // Gap ghosts (V3.4 T80): the dotted Line from Deep work's end to Lunch, the one to the evening plan,
  // and, hovered, the second one from Standup's earlier end: dark, its times in the pill, the first dimmed.
  await scene(page, dir, "home-gap-ghosts", async () => {
    const c = await openPointer(hm("08:30"));
    await page.mouse.move(c.x(1), c.y(hm("10:00")));
    await sleep(500);
  });
  // Sort and Curve (V3.4 T67 Q18, Q33): each split button's ▾ opens its rows, centred under it, the
  // current style bold; Esc closes them. Nothing is run, so the day stays as it was.
  for (const kind of ["Sort", "Curve"]) {
    await scene(page, dir, `home-${kind.toLowerCase()}-menu`, async () => {
      await openPointer();
      await page.getByRole("button", { name: `More ${kind} styles`, exact: true }).click();
      await page.getByRole("menu", { name: `${kind} styles` }).waitFor();
      return async () => {
        await page.keyboard.press("Escape");
        await sleep(200);
      };
    });
  }
  // The zoom presets (V3.4 T77 Q10): the toolbar's % opens them, right-aligned under it; 100% picked
  // (at once: captures run with reduced motion), then the menu opened again, 100% bold as the current
  // one and the default. Esc closes it; the zoom the scene found is put back.
  await scene(page, dir, "home-zoom-presets", async () => {
    await openPointer();
    const presets = page.locator("button[title='Zoom presets']");
    const before = Number((await presets.innerText()).replace("%", ""));
    await presets.click();
    await page.getByRole("menuitem", { name: "100%" }).click();
    await expectZoom(page, 100);
    await presets.click();
    await page.getByRole("menu", { name: "Zoom presets" }).waitFor();
    return async () => {
      await page.keyboard.press("Escape");
      await sleep(200);
      await zoom(page, (before - 100) / 5);
      await expectZoom(page, before);
    };
  });
  // Sub-lanes (V3.4 T69): Standup dropped just right of Deep work, in its column: it takes the right
  // slot, its stations inset stops; undone afterwards, so the scenes after see the fixture as it was.
  await scene(page, dir, "home-sub-lanes", async () => {
    const c = await openPointer();
    await holdAndDrag(page, { x: c.x(1), y: c.y(hm("09:10")) }, { x: c.x(0) + 8, y: c.y(hm("09:10")) });
    await page.mouse.up();
    await sleep(600);
    await page.mouse.move(c.x(4), c.y(hm("13:00")));
    return async () => {
      await page.keyboard.press("Control+z");
      await sleep(600);
    };
  });
  // Straighten (V3.4 T66 Q18): Deep work's end ring dragged to column 3, the Line turned; its menus
  // show Straighten under the grip, in the canvas glyph set (Q36–Q40). Undone afterwards.
  await scene(page, dir, "home-straighten", async () => {
    const c = await openPointer();
    await holdAndDrag(page, { x: c.x(0), y: c.y(hm("10:30")) }, { x: c.x(3), y: c.y(hm("10:30")) });
    await page.mouse.up();
    await sleep(600);
    await page.mouse.move(c.x(5), c.y(hm("13:00")));
    return async () => {
      await page.keyboard.press("Control+z");
      await sleep(600);
    };
  });
  // The column guide (V3.4 T69): Standup held over column 0, the spotlight round the pointer.
  await scene(page, dir, "home-column-guide", async () => {
    const c = await openPointer();
    await holdAndDrag(page, { x: c.x(1), y: c.y(hm("09:10")) }, { x: c.x(0) + 8, y: c.y(hm("09:40")) });
    await sleep(300);
    return () => cancelGesture(page);
  });
  // The toast stack (V3.2 T50): one toast of each kind from the dev preview (Ctrl+Shift+T). The pointer
  // rests on the stack, which pauses the info and success timers; every toast is closed afterwards.
  await scene(page, dir, "toast-kinds", async () => {
    const c = await openPointer();
    await page.mouse.move(c.x(3), c.y(hm("13:00")));
    await page.keyboard.press("Control+Shift+T");
    await page.locator(".toast").nth(2).waitFor();
    await page.locator(".toast").first().hover();
    return async () => {
      while ((await page.locator(".toast__close").count()) > 0) await page.locator(".toast__close").first().click();
    };
  });
  await scene(page, dir, "home-drag-move", async () => {
    const c = await openPointer();
    await holdAndDrag(page, { x: c.x(0), y: c.y(hm("10:00")) }, { x: c.x(0), y: c.y(hm("11:10")) });
    return () => cancelGesture(page);
  });
  await scene(page, dir, "home-drag-resize-end", async () => {
    const c = await openPointer();
    await holdAndDrag(page, { x: c.x(0), y: c.y(hm("10:30")) }, { x: c.x(0), y: c.y(hm("11:40")) });
    return () => cancelGesture(page);
  });
  await scene(page, dir, "home-draw", async () => {
    const c = await openPointer();
    await holdAndDrag(page, { x: c.x(3), y: c.y(hm("09:40")) }, { x: c.x(3), y: c.y(hm("11:20")) });
    return () => cancelGesture(page);
  });
  // A Line drawn across columns: its ghost turns, each station in its own column (V3.4 T73 Q4).
  await scene(page, dir, "home-draw-turn", async () => {
    const c = await openPointer();
    await holdAndDrag(page, { x: c.x(3), y: c.y(hm("09:40")) }, { x: c.x(5), y: c.y(hm("11:20")) });
    return () => cancelGesture(page);
  });
  // Late reading 21:00 → 01:00 next day, dragged down across midnight (S07).
  await scene(page, dir, "home-drag-midnight", async () => {
    const c = await openPointer(hm("19:00"));
    await holdAndDrag(page, { x: c.x(0), y: c.y(hm("22:00")) }, { x: c.x(0), y: c.y(hm("23:40")) });
    return () => cancelGesture(page);
  });
  if (wanted("home-precision")) {
    await page.goto(`${DEV_URL}/settings`);
    await settle(page);
    await pickCreateMethod(page, "Precision");
    await scene(page, dir, "home-precision", async () => {
      const c = await openPointer();
      await page.mouse.click(c.x(3), c.y(hm("09:40"))); // start placed
      await holdAndDrag(page, { x: c.x(3), y: c.y(hm("11:20")) }, { x: c.x(3), y: c.y(hm("11:35")) });
      return () => cancelGesture(page);
    });
    await page.goto(`${DEV_URL}/settings`);
    await settle(page);
    await pickCreateMethod(page, "Draw");
  }

  // Turned Lines (V3.4 T62), at 50% so a whole stretch shows: short (steeper than 45°), long, early
  // bend, the bend across midnight, a selected one (rings at both stations), a future one (washed).
  const openTurns = async (date, activityId, topMinutes) => {
    await openHomeAt(page, activityId, date);
    await zoom(page, -10);
    await expectZoom(page, 50);
    return placeCanvas(page, "home", topMinutes, date);
  };
  await scene(page, dir, "home-turns", async () => {
    const c = await openTurns(manifest.turnDate, manifest.turnActivityId, hm("08:30"));
    await page.mouse.move(c.x(5), c.y(hm("12:00"))); // off every Line
  });
  await scene(page, dir, "home-turns-select", async () => {
    const c = await openTurns(manifest.turnDate, manifest.turnActivityId, hm("08:30"));
    await page.mouse.click(c.x(0), c.y(hm("10:20"))); // Long bend's start leg
    await page.mouse.move(c.x(5), c.y(hm("12:00")));
  });
  await scene(page, dir, "home-turns-midnight", async () => {
    const c = await openTurns(manifest.turnDate, manifest.turnActivityId, hm("20:00"));
    await page.mouse.move(c.x(5), c.y(hm("23:00")));
  });
  await scene(page, dir, "home-turns-future", async () => {
    const c = await openTurns(manifest.futureDate, manifest.futureActivityId, hm("08:00"));
    await page.mouse.move(c.x(5), c.y(hm("10:00")));
  });

  // Day rail and camera (T42): rail click → jump; held rail drag → day-pick; calendar spiral.
  await scene(page, dir, "home-rail-click", async () => {
    await open();
    await clickRailDayBelow(page, "Day rail");
  });
  await scene(page, dir, "home-rail-pick", async () => {
    await open();
    return holdOnRail(page, "Day rail", 40);
  });
  await scene(page, dir, "home-calendar", async () => {
    await open();
    await openCalendar(page);
  });
  await scene(page, dir, "home-history", async () => {
    const c = await openPointer();
    return showHistory(page, { x: c.x(0), y: c.y(hm("09:00")) }, { x: c.x(0), y: c.y(hm("09:30")) }, { x: c.x(0), y: c.y(hm("10:00")) });
  });
  await scene(page, dir, "home-calendar-pick", async () => {
    await open();
    await openCalendar(page);
    await page.locator(".msp__card.is-focus").click(); // September 2026 → its days
    const day = page.locator(`.msp__day[aria-label='${CALENDAR_PICK_DATE}']`);
    await day.click(); // centres the day
    await day.click(); // picks it: handoff, Home lands on that day
  });
}

/** Group sandbox at 50% (the old 100%, V3.4 T60), Day 1 05:00 at the top: Wake (Dot 06:00), Run 07:00–08:00. */
async function groupScenes(page, manifest, dir) {
  const open = async () => {
    await page.goto(`${DEV_URL}/library/groups/${manifest.groupId}`);
    await settle(page);
    await expectZoom(page, 150);
  };
  const at50 = async () => {
    await open();
    await zoom(page, -20);
    await expectZoom(page, 50);
    return placeCanvas(page, "group", hm("05:00"));
  };

  await scene(page, dir, "sandbox-z150", () => open());
  await scene(page, dir, "sandbox-z50", async () => {
    await open();
    await zoom(page, -20);
    await expectZoom(page, 50);
  });
  await scene(page, dir, "sandbox-hover", async () => {
    const c = await at50();
    await page.mouse.move(c.x(0), c.y(hm("06:00"))); // Wake, a Dot (handles paint only on Dots)
  });
  await scene(page, dir, "sandbox-select", async () => {
    const c = await at50();
    await page.mouse.click(c.x(0), c.y(hm("07:30")));
    await page.mouse.move(c.x(3), c.y(hm("10:00")));
  });
  await scene(page, dir, "sandbox-drag-move", async () => {
    const c = await at50();
    await holdAndDrag(page, { x: c.x(0), y: c.y(hm("07:30")) }, { x: c.x(0), y: c.y(hm("08:40")) });
    return () => cancelGesture(page);
  });
  await scene(page, dir, "sandbox-drag-resize-end", async () => {
    const c = await at50();
    await holdAndDrag(page, { x: c.x(0), y: c.y(hm("08:00")) }, { x: c.x(0), y: c.y(hm("09:10")) });
    return () => cancelGesture(page);
  });
  await scene(page, dir, "sandbox-draw", async () => {
    const c = await at50();
    await holdAndDrag(page, { x: c.x(0), y: c.y(hm("10:10")) }, { x: c.x(0), y: c.y(hm("11:40")) });
    return () => cancelGesture(page);
  });
  if (wanted("sandbox-precision")) {
    await open();
    await pickCreateMethod(page, "Precision");
    await scene(page, dir, "sandbox-precision", async () => {
      const c = await at50();
      await page.mouse.click(c.x(0), c.y(hm("10:10")));
      await holdAndDrag(page, { x: c.x(0), y: c.y(hm("11:40")) }, { x: c.x(0), y: c.y(hm("11:55")) });
      return () => cancelGesture(page);
    });
    await open();
    await pickCreateMethod(page, "Draw");
  }

  await scene(page, dir, "sandbox-history", async () => {
    const c = await at50();
    return showHistory(page, { x: c.x(0), y: c.y(hm("07:30")) }, { x: c.x(0), y: c.y(hm("08:00")) }, { x: c.x(0), y: c.y(hm("08:30")) });
  });

  // Station menus (V3.4 T65): Wake's Dot selected: ▲ / ▼, and the grip and Spread (no Now or play here).
  await scene(page, dir, "sandbox-station-menus", async () => {
    const c = await at50();
    await page.mouse.click(c.x(0), c.y(hm("06:00")));
    await page.mouse.move(c.x(4), c.y(hm("09:00")));
  });

  // Day rail and camera (T42).
  await scene(page, dir, "sandbox-rail-click", async () => {
    await open();
    await clickRailDayBelow(page, "Group day rail");
  });
  await scene(page, dir, "sandbox-rail-pick", async () => {
    await open();
    return holdOnRail(page, "Group day rail", 40);
  });
}

/** Open the tag pop of the editor on screen and wait for it. */
async function openTagPop(page) {
  await page.locator(".cat-add").click();
  await page.locator(".tag-pop").waitFor();
}

/** Open a tag's status panel in Library → Tags. */
async function openTagPanel(page, name) {
  await page.goto(`${DEV_URL}/library/categories`);
  await settle(page);
  await page.locator("[data-cat-row]", { hasText: name }).locator(".tag-btn").click();
  await page.locator(".panel-layer").waitFor();
}

/** Open a template's editor in Library → Templates. */
async function openTemplate(page, topic) {
  await page.goto(`${DEV_URL}/library/templates`);
  await settle(page);
  await page.locator("[data-tpl-row]", { hasText: topic }).click();
  await page.locator(".template-dock .tag-field").waitFor();
}

/** Shared UI pieces (T44): the tag pop in each editor, the template editor, the tag editor panel. */
async function sharedUiScenes(page, manifest, dir) {
  await scene(page, dir, "editor-tags", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    await page.locator(CLOSE_EDITOR).waitFor();
    await openTagPop(page);
  });
  await scene(page, dir, "sandbox-tags", async () => {
    await page.goto(`${DEV_URL}/library/groups/${manifest.groupId}`);
    await settle(page);
    await page.locator(".activity-row", { hasText: "Run" }).click(); // Summary list selects the member
    await openTagPop(page);
  });
  await scene(page, dir, "library-template", () => openTemplate(page, "Code review"));
  await scene(page, dir, "library-template-tags", async () => {
    await openTemplate(page, "Code review");
    await openTagPop(page);
  });
  await scene(page, dir, "library-tag-panel", () => openTagPanel(page, "Health"));
  // A tag held mid-drag (V3.4 T55; Q7: height picks the gap, sideways travel the level): Home
  // straight up above Work (reorder), then under Health one indent right (nest). Esc cancels.
  const holdTag = async (name, target) => {
    await page.goto(`${DEV_URL}/library/categories`);
    await settle(page);
    const grip = page.locator("[data-cat-row]", { hasText: name }).locator("[data-row-grip]");
    const g = await grip.boundingBox();
    const to = await target();
    const x = g.x + g.width / 2;
    await page.mouse.move(x, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(x + to.dx, to.y, { steps: 12 });
    return async () => {
      await page.keyboard.press("Escape");
      await page.mouse.up();
    };
  };
  const rowBox = (name) => page.locator("[data-cat-row]", { hasText: name }).first().locator(".tag-btn").boundingBox();
  await scene(page, dir, "library-tag-drag-reorder", () =>
    holdTag("Home", async () => {
      const w = await rowBox("Work");
      return { dx: 0, y: w.y + 2 };
    }),
  );
  await scene(page, dir, "library-tag-drag-nest", () =>
    holdTag("Home", async () => {
      const h = await rowBox("Health");
      return { dx: 16, y: h.y + h.height + 6 };
    }),
  );
  // A template and a group held mid-drag (V3.4 T55): the last row above the first; Esc cancels.
  const holdLast = async (url, rowSel) => {
    await page.goto(`${DEV_URL}${url}`);
    await settle(page);
    const rows = page.locator(rowSel);
    const g = await rows.last().locator("[data-row-grip]").boundingBox();
    const first = await rows.first().boundingBox();
    await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2);
    await page.mouse.down();
    await page.mouse.move(g.x + g.width / 2, first.y + 4, { steps: 12 });
    // On to the top of the next row, still dropping above it: nothing but the line may react (Q9).
    await page.mouse.move(g.x + g.width / 2, first.y + first.height + 4, { steps: 4 });
    return async () => {
      await page.keyboard.press("Escape");
      await page.mouse.up();
    };
  };
  await scene(page, dir, "library-template-drag", () => holdLast("/library/templates", "[data-tpl-row]"));
  await scene(page, dir, "library-group-drag", () => holdLast("/library/groups", "[data-group-row]"));
  // The active ring of a first tag and of a first child, where the tree once clipped it (V3.4 T54).
  await scene(page, dir, "library-tag-first", () => openTagPanel(page, "Work"));
  await scene(page, dir, "library-tag-first-child", () => openTagPanel(page, "Dev"));
}

/**
 * Dialogs and the floating surfaces no other scene opens (V3.2 T24, check CHK-2): baselined on the
 * old look first, so the dialog shell and the Slate surfaces show up in the diff. Nothing is saved:
 * each dialog closes with Cancel, and the jump prompt is left unanswered.
 */
async function surfaceScenes(page, manifest, dir) {
  // The delete button (V3.4 T57): each opened with its trash; Esc folds it back, so nothing goes.
  const openDelete = async (where) => {
    await page.locator(`${where} .del__trash`).click();
    await page.locator(`${where} .del--open`).waitFor();
    return () => page.keyboard.press("Escape");
  };
  // Work reaches past itself (Dev › Rust, tagged activities): the bubble with counts, opening left.
  await scene(page, dir, "library-tag-delete", async () => {
    await openTagPanel(page, "Work");
    return openDelete(".panel-layer");
  });
  await scene(page, dir, "library-template-delete", async () => {
    await openTemplate(page, "Walk");
    return openDelete(".template-dock");
  });
  // Opens left over the name; Draw / Precision stay uncovered.
  await scene(page, dir, "sandbox-group-delete", async () => {
    await page.goto(`${DEV_URL}/library/groups/${manifest.groupId}`);
    await settle(page);
    return openDelete(".group-name");
  });
  // The property editor's trash, on the band (V3.4 T59): the bubble below with its warning.
  await scene(page, dir, "editor-delete-open", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    return openDelete(".property-editor .band");
  });
  // The property editor (V3.4 T59): the band's Colour open (the 20 swatches); a Dot's one "At"
  // station; a plan member's Group stop with its times locked.
  await scene(page, dir, "editor-colour-open", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    await page.locator(".band button", { hasText: "Colour" }).click();
    await page.locator(".band .grow.on").waitFor();
  });
  await scene(page, dir, "editor-event", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Lunch" }).click();
    await page.locator(".property-editor .metro").waitFor();
  });
  await scene(page, dir, "editor-plan", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Stretch" }).click();
    await page.locator(".property-editor .plan-members").waitFor();
  });
  // A plan member: the bubble's two choices, no tick.
  await scene(page, dir, "editor-delete-plan", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Stretch" }).click();
    return openDelete(".property-editor .band");
  });
  // The editor's time picker (V3.4 T52): Start time in Type (a click on its digits) and in Scroll
  // (its pen). Esc cancels, so nothing is saved.
  const startTime = "[role='group'][aria-label='Start time']";
  await scene(page, dir, "editor-time-type", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    await page.locator(`${startTime} .picker__hit`).click();
    await page.locator(`${startTime} input[aria-label='Hours']`).waitFor();
    return () => page.keyboard.press("Escape");
  });
  // The editor's date picker (V3.4 T53): Start date opened with a click on its text.
  await scene(page, dir, "editor-date", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    await page.locator("[role='group'][aria-label='Start date'] .picker__hit").click();
    await page.locator("[role='group'][aria-label='Start date'] .dp__weeks").waitFor();
    return () => page.keyboard.press("Escape");
  });
  await scene(page, dir, "editor-time-scroll", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    await page.locator(`${startTime} [aria-label='Edit time']`).click();
    await page.locator(`${startTime} .tp__wheel`).first().waitFor();
    return () => page.keyboard.press("Escape");
  });
  // The editor's list picker (V3.4 T56): Template opened from the keyboard, ↓ to the second row
  // ("Code review", under Blank); Esc closes, so nothing is applied.
  await scene(page, dir, "editor-template-open", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    const field = page.locator("[role='combobox'][aria-label='Template']");
    await field.focus();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.locator(".lp__row--active", { hasText: "Code review" }).waitFor();
    return () => page.keyboard.press("Escape");
  });
  await scene(page, dir, "library-colour-pack", async () => {
    await openTagPanel(page, "Health");
    await page.locator(".panel-layer [data-colour-pick] .btn").click();
    await page.locator(".panel-layer .swatches").waitFor();
  });
  const openFilter = async () => {
    await openTagPanel(page, "Health");
    await page.locator(".panel-layer .used").click();
    await page.locator(".panel-layer [data-filter-toggle]").click();
    await page.locator(".panel-layer .filter-pop").waitFor();
  };
  await scene(page, dir, "library-filter", openFilter);
  // The date picker (V3.4 T53): Day From opened into its calendar with the pen; Esc cancels after.
  await scene(page, dir, "library-filter-day", async () => {
    await openFilter();
    await page.locator(".filter-pop [role='group'][aria-label='Day from'] [aria-label='Edit date']").click();
    await page.locator(".filter-pop .dp__weeks").waitFor();
    return () => page.keyboard.press("Escape");
  });
  // The time picker (V3.4 T52): From opened into its wheels with the pen; Esc cancels after the shot.
  await scene(page, dir, "library-filter-time", async () => {
    await openFilter();
    await page.locator(".filter-pop [role='group'][aria-label='Time from'] [aria-label='Edit time']").click();
    await page.locator(".filter-pop .tp__wheel").first().waitFor();
    return () => page.keyboard.press("Escape");
  });
  await scene(page, dir, "library-jump-ask", async () => {
    await openTagPanel(page, "Health");
    await page.locator(".panel-layer .used").click();
    await page.locator(".panel-layer .usage .activity-row").first().click();
    await page.locator(".jump-ask").waitFor();
  });
}

/**
 * Squircle corner mode (V3.2 T24): four screens with `data-corners="squircle"` set on <html> after
 * the scene's navigation, and set back after the shot. This tests the mode's CSS; the setting that
 * writes the attribute has a unit test (tests/composables/corners.test.ts).
 */
async function squircleScenes(page, manifest, dir) {
  const mode = (corners) => page.evaluate((c) => {
    document.documentElement.dataset.corners = c;
  }, corners);
  const squircle = async () => {
    await mode("squircle");
    return () => mode("round");
  };
  const openEditor = async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    await page.locator(CLOSE_EDITOR).waitFor();
  };
  await scene(page, dir, "squircle-review", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    return squircle();
  });
  await scene(page, dir, "squircle-editor", async () => {
    await openEditor();
    return squircle();
  });
  await scene(page, dir, "squircle-tag-panel", async () => {
    await openTagPanel(page, "Health");
    return squircle();
  });
  // A dialog in squircle corners: "Ungroup this plan?" (the tag's delete dialog went in V3.4 T57).
  await scene(page, dir, "squircle-dialog", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Stretch" }).click();
    await page.locator("button", { hasText: "Ungroup" }).click();
    await page.locator("[role='dialog']").waitFor();
    const reset = await squircle();
    return async () => {
      await reset();
      await page.locator("[role='dialog'] button", { hasText: "Cancel" }).click();
    };
  });
}

/** Drag a page's split gutter `dx` px (negative = narrower main pane). */
async function dragGutter(page, dx) {
  const box = await page.locator(".gutter").boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 6 });
  await page.mouse.up();
}

/**
 * The property editor's new looks on the dev page (V3.4 T59 S1.6): at rest; the station time in
 * Type and in Scroll; the station date open; the Doing heads; the on-colour template chip open.
 * Esc closes each.
 */
async function looksScenes(page, dir) {
  const openLooks = async () => {
    await page.goto(`${DEV_URL}/dev/looks`);
    await settle(page);
  };
  const start = "[role='group'][aria-label='Start time']";
  await scene(page, dir, "dev-looks", openLooks);
  await scene(page, dir, "dev-looks-time-type", async () => {
    await openLooks();
    await page.locator(`${start} .picker__hit`).click();
    await page.locator(`${start} input[aria-label='Hours']`).waitFor();
    return () => page.keyboard.press("Escape");
  });
  await scene(page, dir, "dev-looks-time-scroll", async () => {
    await openLooks();
    await page.locator(`${start} [aria-label='Edit time']`).click();
    await page.locator(`${start} .tp__wheel`).first().waitFor();
    return () => page.keyboard.press("Escape");
  });
  await scene(page, dir, "dev-looks-date", async () => {
    await openLooks();
    await page.locator("[role='group'][aria-label='Start date'] .picker__hit").click();
    await page.locator("[role='group'][aria-label='Start date'] .dp__weeks").waitFor();
    return () => page.keyboard.press("Escape");
  });
  // The Doing heads: the list mark's, pointing right, and the station's, 24px pointing down (Q13).
  await scene(page, dir, "dev-looks-doing", async () => {
    await openLooks();
    await page.locator(".doing").scrollIntoViewIfNeeded();
  });
  await scene(page, dir, "dev-looks-template", async () => {
    await openLooks();
    await page.locator(".band [role='combobox'][aria-label='Template']").first().click();
    await page.locator(".band .lp__row").first().waitFor();
    return () => page.keyboard.press("Escape");
  });
}

/** Popover and screen shells (T49): the three pop-ups and a resized split on both pages. */
async function shellScenes(page, manifest, dir) {
  const openSandbox = async () => {
    await page.goto(`${DEV_URL}/library/groups/${manifest.groupId}`);
    await settle(page);
  };
  await scene(page, dir, "home-insert-plan", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.getByRole("button", { name: "Insert group / plan" }).click();
    await page.locator(".pop[data-insert-plan]").waitFor();
  });
  await scene(page, dir, "library-group-preview", async () => {
    await page.goto(`${DEV_URL}/library/groups`);
    await page.locator("[data-group-row]").first().click();
    await page.locator(".preview .summary").waitFor();
  });
  await scene(page, dir, "sandbox-import", async () => {
    await openSandbox();
    await page.getByLabel("Search Templates").fill("Walk");
    await page.locator(".entries button").waitFor();
  });
  await scene(page, dir, "sandbox-pomodoro", async () => {
    await openSandbox();
    await page.locator("[data-pomodoro-builder]").click();
    await page.locator("form.builder").waitFor();
  });
  await scene(page, dir, "home-resized", async () => {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await dragGutter(page, -120);
  });
  await scene(page, dir, "sandbox-resized", async () => {
    await openSandbox();
    await dragGutter(page, -120);
  });
}

/** Step 3: open each screen on the fixed date and screenshot it. */
async function captureScenes(page, manifest, dir) {
  if (only?.includes("tag-usage")) {
    const { verifyTagUsage } = await import("./tagUsage.mjs");
    await verifyTagUsage(page, dir, openTagPanel);
    return;
  }
  if (only?.includes("tag-filter")) {
    const { verifyTagFilter } = await import("./tagFilter.mjs");
    await verifyTagFilter(page, dir, openTagPanel);
    return;
  }
  if (only?.includes("tag-tree")) {
    const { verifyTagTree } = await import("./tagTree.mjs");
    await verifyTagTree(page, dir, DEV_URL);
    return;
  }
  if (only?.includes("routines")) {
    const { verifyRoutines } = await import("./routines.mjs");
    await verifyRoutines(page, dir, DEV_URL);
    return;
  }
  // Home + Review on the fixed day; editor opened from the Review list (a real user path),
  // then Home + Review at three zooms.
  if (["editor", "home-z100", "home-z50", "home-z200"].some(wanted)) {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    await page.locator(CLOSE_EDITOR).waitFor();
    await shot(page, dir, "editor");
    await page.click(CLOSE_EDITOR);
    await expectZoom(page, 100);
    await shot(page, dir, "home-z100");
    await zoom(page, -10);
    await expectZoom(page, 50);
    await shot(page, dir, "home-z50");
    await zoom(page, 30);
    await expectZoom(page, 200);
    await shot(page, dir, "home-z200");
  }

  // Evening of the same day: the plan (washed colour) and the overnight activity.
  await scene(page, dir, "home-evening", () => openHomeAt(page, manifest.eveningActivityId, manifest.date));

  // Sandbox opens at 150% at 0h; zoom out so every member (6h, 7–8h, 20h → Day 2) is on screen.
  await scene(page, dir, "sandbox", async () => {
    await page.goto(`${DEV_URL}/library/groups/${manifest.groupId}`);
    await settle(page);
    await zoom(page, -25);
    await expectZoom(page, 25);
  });

  for (const [name, path] of [
    ["library-categories", "/library/categories"],
    ["library-templates", "/library/templates"],
    ["library-groups", "/library/groups"],
    ["settings", "/settings"],
  ]) {
    await scene(page, dir, name, async () => {
      await page.goto(`${DEV_URL}${path}`);
      await settle(page);
    });
  }

  // Gesture scenes (T41); each cancels its gesture, so nothing is saved.
  await trackPointerId(page);
  await homeScenes(page, manifest, dir);
  await groupScenes(page, manifest, dir);
  await sharedUiScenes(page, manifest, dir);
  await shellScenes(page, manifest, dir);
  await surfaceScenes(page, manifest, dir);
  await squircleScenes(page, manifest, dir);
  await looksScenes(page, dir);

  // Last, because it edits the fixture: write a note in Markdown and render it (markdown-it +
  // Tiptap), where a CSP style or script rule would bite first. Filling the Source tab is
  // deterministic; typing into the rich editor depended on where the click left the cursor.
  if (["editor-note", "editor-note-source"].some(wanted)) {
    await openHomeAt(page, manifest.editorActivityId, manifest.date);
    await page.locator(".activity-row", { hasText: "Deep work" }).click();
    // The note opens as a sheet over the line (V3.4 T59 Q9).
    await page.locator(".property-editor button", { hasText: "Open note" }).click();
    await page.locator(".note-sheet.on").waitFor();
    await page.locator(".note-tab", { hasText: "Source" }).click();
    const source = page.locator(".note-panel--source");
    await source.scrollIntoViewIfNeeded();
    await source.fill(NOTE_MARKDOWN);
    await page.locator(".note-tab", { hasText: "Write" }).click();
    await page.evaluate(() => document.activeElement?.blur()); // no blinking caret in the shot
    await shot(page, dir, "editor-note");
    await page.locator(".note-tab", { hasText: "Source" }).click();
    await shot(page, dir, "editor-note-source");
  }
}

/** Two window sizes for the grid check: one whole squares, one with 8px and 12px left over. */
const GRID_VIEWPORTS = [VIEWPORT, { width: 1000, height: 700 }];

/**
 * Every [data-grid] box on screen (V3.2 T25): left and top on a 16px line, counted from its
 * scroller's content (lines move with scrolled content, CHK-2); height, and width when the box has
 * a fill, whole 8px units. A side that touches the window edge takes the leftover (CHK-8).
 */
function gridMisses(page) {
  return page.evaluate(() => {
    const off = (v, step) => Math.abs(v / step - Math.round(v / step)) * step > 0.05;
    const scroller = (el) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const s = getComputedStyle(p);
        if (/auto|scroll/.test(`${s.overflowX} ${s.overflowY}`)) return p;
      }
      return null;
    };
    const origin = (s) => {
      if (!s) return { x: 0, y: 0 };
      const r = s.getBoundingClientRect();
      return { x: r.left + s.clientLeft - s.scrollLeft, y: r.top + s.clientTop - s.scrollTop };
    };
    const boxes = [...document.querySelectorAll("[data-grid]")].map((el) => ({
      name: `${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`,
      r: el.getBoundingClientRect(),
      o: origin(scroller(el)),
      filled: getComputedStyle(el).backgroundColor !== "rgba(0, 0, 0, 0)",
    }));
    const rules = [
      (b) => off(b.r.left - b.o.x, 16) && `left ${b.r.left}`,
      (b) => off(b.r.top - b.o.y, 16) && `top ${b.r.top}`,
      (b) => b.filled && b.r.right < innerWidth - 0.5 && off(b.r.width, 8) && `width ${b.r.width}`,
      (b) => b.r.bottom < innerHeight - 0.5 && off(b.r.height, 8) && `height ${b.r.height}`,
    ];
    const shown = boxes.filter((b) => b.r.width > 0 && b.r.height > 0);
    return {
      checked: shown.length,
      misses: shown.flatMap((b) => rules.map((rule) => rule(b)).filter(Boolean).map((miss) => `${b.name} ${miss}`)),
    };
  });
}

/** The grid check: each screen at each window size; returns the misses. */
async function gridScenes(page, manifest, dir) {
  const goto = async (path) => {
    await page.goto(`${DEV_URL}${path}`);
    await settle(page);
  };
  const screens = [
    ["home-review", () => openHomeAt(page, manifest.editorActivityId, manifest.date)],
    ["home-editor", async () => {
      await openHomeAt(page, manifest.editorActivityId, manifest.date);
      await page.locator(".activity-row", { hasText: "Deep work" }).click();
      await page.locator(CLOSE_EDITOR).waitFor();
    }],
    ["home-insert-plan", async () => {
      await openHomeAt(page, manifest.editorActivityId, manifest.date);
      await page.getByRole("button", { name: "Insert group / plan" }).click();
      await page.locator(".pop[data-insert-plan]").waitFor();
    }],
    ["sandbox", () => goto(`/library/groups/${manifest.groupId}`)],
    ["library-categories", () => goto("/library/categories")],
    ["library-tag-panel", () => openTagPanel(page, "Health")],
    ["library-templates", () => goto("/library/templates")],
    ["library-groups", () => goto("/library/groups")],
    ["settings", () => goto("/settings")],
  ];
  const misses = [];
  for (const size of GRID_VIEWPORTS) {
    await page.setViewportSize(size);
    for (const [name, open] of screens) {
      if (!wanted(name)) continue;
      await open();
      const found = await gridMisses(page);
      log(`  ${name} @${size.width}: ${found.checked} boxes checked`);
      for (const miss of found.misses) misses.push(`${name} @${size.width}×${size.height}: ${miss}`);
      await page.keyboard.press("Control+Shift+G");
      await shot(page, dir, `${name}-${size.width}`);
      await page.keyboard.press("Control+Shift+G");
    }
  }
  await page.setViewportSize(VIEWPORT);
  return misses;
}

function compare(currentDir) {
  const diffDir = join(WORK, "diff");
  rmSync(diffDir, { recursive: true, force: true });
  mkdirSync(diffDir, { recursive: true });
  let failed = 0;
  for (const file of readdirSync(BASELINE_DIR).filter((f) => f.endsWith(".png") && wanted(f))) {
    const cur = join(currentDir, file);
    if (!existsSync(cur)) {
      log(`MISSING ${file}`);
      failed++;
      continue;
    }
    const a = PNG.sync.read(readFileSync(join(BASELINE_DIR, file)));
    const b = PNG.sync.read(readFileSync(cur));
    if (a.width !== b.width || a.height !== b.height) {
      log(`SIZE ${file}: ${a.width}x${a.height} → ${b.width}x${b.height}`);
      failed++;
      continue;
    }
    const diff = new PNG({ width: a.width, height: a.height });
    const n = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.1 });
    if (n > 0) {
      writeFileSync(join(diffDir, file), PNG.sync.write(diff));
      failed++;
    }
    const detail = n ? ` (${n} px → .capture/diff/${file})` : "";
    log(`${n === 0 ? "same" : "DIFF"} ${file}${detail}`);
  }
  return failed;
}

async function main() {
  mkdirSync(WORK, { recursive: true });
  const base = await ensureBase();
  const fixture = buildFixture(base);

  removeDbFiles(APP_DB);
  copyFileSync(fixture.db, APP_DB);

  const outDir = { baseline: BASELINE_DIR, grid: join(WORK, "grid") }[mode] ?? join(WORK, "current");
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });

  log(`capturing (${mode}) → ${outDir}`);
  const app = startApp();
  try {
    await waitForCdp(app);
    const { browser, page } = await connect();
    const violations = await watchCsp(page);
    await page.goto(`${DEV_URL}/`);
    await page.waitForSelector("#app *", { timeout: 60_000 });
    await expectCspEnforced(page, violations);
    if (mode === "grid") {
      const misses = await gridScenes(page, fixture.manifest, outDir);
      log(misses.length ? `${misses.length} box(es) off the grid:\n  ${misses.join("\n  ")}` : "every box on the grid");
      process.exitCode = misses.length ? 1 : 0;
    } else {
      await captureScenes(page, fixture.manifest, outDir);
    }
    await browser.close();
    if (violations.length > 0) {
      throw new Error(`Content Security Policy violations (${violations.length}):\n  ${[...new Set(violations)].join("\n  ")}`);
    }
    log("no CSP violations");
  } finally {
    stopApp(app);
  }

  if (mode === "diff") {
    const failed = compare(outDir);
    log(failed ? `${failed} screen(s) differ` : "all screens identical");
    process.exitCode = failed ? 1 : 0;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
