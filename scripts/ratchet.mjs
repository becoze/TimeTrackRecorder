// Quality ratchet (V3.3 T35) — the coverage, duplication and raw-colour steps of `npm run check`.
//
// Each metric passes when its percentage holds OR its absolute count did not get worse.
// Ratios alone fail when a task deletes well-tested or unique code (the count improves,
// the percentage drops); counts alone would block deletions that lower coverage of the rest.
// Baselines in ratchet.json only ever move toward the target.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BASELINE = "ratchet.json";
const COVERAGE = "coverage/coverage-summary.json";
const DUPLICATION = ".reports/jscpd/jscpd-report.json";
// Colours live in tokens.css; the swatch palette is content, not chrome (V3.2 T22).
const COLOUR_HOMES = new Set(["src/styles/tokens.css", "src/lib/timeline/colourCycle.ts"]);
// A hex colour, or rgb() / hsl() written out (code that builds `rgb(${…})` from a colour is derived).
const RAW_COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\((?!\$\{)/g;

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const base = read(BASELINE);
const next = structuredClone(base);
const failures = [];
const rows = [];

// Coverage: percent must not drop below the floor, unless uncovered items did not grow.
const coverage = read(COVERAGE).total;
for (const metric of ["lines", "statements", "branches", "functions"]) {
  const { total, covered, pct } = coverage[metric];
  const uncovered = total - covered;
  const was = base.coverage[metric];
  const ok = pct >= was.pct || uncovered <= was.uncovered;
  rows.push([`coverage ${metric}`, `${pct}% (floor ${was.pct}%)`, `${uncovered} uncovered (max ${was.uncovered})`, ok]);
  if (!ok) failures.push(`coverage ${metric}`);
  next.coverage[metric] = { pct: Math.max(was.pct, pct), uncovered: Math.min(was.uncovered, uncovered) };
}

// Duplication: percent must not rise above the ceiling, unless duplicated lines and clones did not grow.
const dup = read(DUPLICATION).statistics.total;
const pct = Math.round(dup.percentage * 100) / 100;
const was = base.duplication;
const fewer = dup.duplicatedLines <= was.lines && dup.clones <= was.clones;
const dupOk = pct <= was.pct || fewer;
rows.push(["duplication", `${pct}% (ceiling ${was.pct}%)`, `${dup.duplicatedLines} lines / ${dup.clones} clones (max ${was.lines} / ${was.clones})`, dupOk]);
if (!dupOk) failures.push("duplication");
next.duplication = {
  pct: Math.min(was.pct, pct),
  lines: Math.min(was.lines, dup.duplicatedLines),
  clones: Math.min(was.clones, dup.clones),
};

// Raw colours: a literal outside the colour homes must become a token; the count never grows.
const colourHits = [];
for (const entry of readdirSync("src", { recursive: true })) {
  const file = join("src", entry).replaceAll("\\", "/");
  if (!/\.(vue|css|ts)$/.test(file) || COLOUR_HOMES.has(file)) continue;
  readFileSync(file, "utf8").split("\n").forEach((line, i) => {
    for (const m of line.matchAll(RAW_COLOUR)) colourHits.push(`${file}:${i + 1} ${m[0]}`);
  });
}
const colourMax = base.rawColours;
const colourOk = colourHits.length <= colourMax;
rows.push(["raw colours", `${colourHits.length} (max ${colourMax})`, "outside tokens.css", colourOk]);
if (!colourOk) {
  console.error(`Raw colour literals (make each a token in tokens.css):\n  ${colourHits.join("\n  ")}\n`);
  failures.push("raw colours");
}
next.rawColours = Math.min(colourMax, colourHits.length);

for (const [name, ratio, count, ok] of rows) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name.padEnd(20)} ${ratio.padEnd(28)} ${count}`);
}
if (failures.length > 0) {
  console.error(`\nRatchet failed: ${failures.join(", ")}. Coverage and duplication fail when percentage and count both got worse; raw colours when the count grew.`);
  process.exit(1);
}
if (JSON.stringify(next) !== JSON.stringify(base)) {
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`\n${BASELINE} tightened — commit it with this change.`);
}
