// Parity screenshots (V3.3 T31) — fix-plan §3 S20.
//
//   npm run capture -- --baseline   capture and save as the baseline (design refs/parity/)
//   npm run capture                 capture into .capture/current/
//   npm run capture:diff            capture, then pixel-compare with the baseline (exit 1 on any difference)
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
 * Elements that depend on the real clock: the live clock / countdown, and the header
 * date off Home (it shows today there; on Home it shows the fixed fixture day, unmasked).
 */
const MASK = [".now-clock", ".countdown", ".date-label.muted"];

/** Tools run as `node <entry.js>` (no shell, no PATH lookup). */
const TAURI_CLI = join(ROOT, "node_modules/@tauri-apps/cli/tauri.js");
const VITEST_CLI = join(ROOT, "node_modules/vitest/vitest.mjs");
const TASKKILL = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "taskkill.exe");

function readMode(argv) {
  if (argv.includes("--baseline")) return "baseline";
  if (argv.includes("--diff")) return "diff";
  return "capture";
}
const mode = readMode(process.argv.slice(2));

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

/** Step 1 (once): let the real app create an empty DB, so it carries the Rust migration ledger. */
async function ensureBase() {
  const base = join(WORK, "base.db");
  if (existsSync(base)) return base;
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
    env: { ...process.env, CAPTURE_BASE: base, CAPTURE_OUT: out, CAPTURE_MANIFEST: manifest },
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
  const mask = MASK.map((sel) => page.locator(sel));
  return page.screenshot({ mask, maskColor: "#FF00FF", animations: "disabled" });
}

function samePixels(a, b) {
  const pa = PNG.sync.read(a);
  const pb = PNG.sync.read(b);
  if (pa.width !== pb.width || pa.height !== pb.height) return false;
  return pixelmatch(pa.data, pb.data, null, pa.width, pa.height, { threshold: 0 }) === 0;
}

/** Save the screen once two frames in a row are identical (a fixed wait proved unreliable). */
async function shot(page, dir, name) {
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

/** Header zoom buttons, one 10% step per click (Ctrl+wheel needs the pointer on the canvas). */
async function zoom(page, steps) {
  const button = page.locator(`button[title='${steps > 0 ? "Zoom in" : "Zoom out"}']`);
  for (let i = 0; i < Math.abs(steps); i++) {
    await button.click();
    await sleep(80);
  }
}

async function expectZoom(page, percent) {
  const label = await page.locator("button[title='Reset zoom to 100%']").innerText();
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

/** Step 3: open each screen on the fixed date and screenshot it. */
async function captureScenes(page, manifest, dir) {
  // Home + Review on the fixed day; editor opened from the Review list (a real user path).
  await openHomeAt(page, manifest.editorActivityId, manifest.date);
  await page.locator(".activity-row", { hasText: "Deep work" }).click();
  await page.locator(CLOSE_EDITOR).waitFor();
  await shot(page, dir, "editor");

  // Home + Review at three zooms.
  await page.click(CLOSE_EDITOR);
  await expectZoom(page, 100);
  await shot(page, dir, "home-z100");
  await zoom(page, -5);
  await expectZoom(page, 50);
  await shot(page, dir, "home-z50");
  await zoom(page, 15);
  await expectZoom(page, 200);
  await shot(page, dir, "home-z200");

  // Evening of the same day: the plan (washed colour) and the overnight activity.
  await openHomeAt(page, manifest.eveningActivityId, manifest.date);
  await shot(page, dir, "home-evening");

  // Sandbox opens at 300% around noon; zoom out so every member (6h, 7–8h, 20h → Day 2) is on screen.
  await page.goto(`${DEV_URL}/library/groups/${manifest.groupId}`);
  await settle(page);
  await zoom(page, -25);
  await expectZoom(page, 50);
  await shot(page, dir, "sandbox");

  for (const [name, path] of [
    ["library-categories", "/library/categories"],
    ["library-templates", "/library/templates"],
    ["library-groups", "/library/groups"],
    ["settings", "/settings"],
  ]) {
    await page.goto(`${DEV_URL}${path}`);
    await settle(page);
    await shot(page, dir, name);
  }

  // Last, because it edits the fixture: write a note in Markdown and render it (markdown-it +
  // Tiptap), where a CSP style or script rule would bite first. Filling the Source tab is
  // deterministic; typing into the rich editor depended on where the click left the cursor.
  await openHomeAt(page, manifest.editorActivityId, manifest.date);
  await page.locator(".activity-row", { hasText: "Deep work" }).click();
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

function compare(currentDir) {
  const diffDir = join(WORK, "diff");
  rmSync(diffDir, { recursive: true, force: true });
  mkdirSync(diffDir, { recursive: true });
  let failed = 0;
  for (const file of readdirSync(BASELINE_DIR).filter((f) => f.endsWith(".png"))) {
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

  const outDir = mode === "baseline" ? BASELINE_DIR : join(WORK, "current");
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
    await captureScenes(page, fixture.manifest, outDir);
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
