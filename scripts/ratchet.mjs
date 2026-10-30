// Quality ratchet (V3.3 T35) — the coverage, duplication, raw-colour and raw-type steps of `npm run check`.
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
// Type lives in tokens.css too: a size that isn't var(--size-*), a weight other than 400 / 700, a numeric `font:` (V3.2 T23).
const TYPE_HOMES = new Set(["src/styles/tokens.css"]);
const RAW_TYPE = [
  /font-size:(?!\s*var\(--size-)[^;]+/g,
  /font-weight:(?!\s*(?:400|700|inherit|100 900)\s*;)[^;]+/g,
  /\bfont:[^;]*\d[^;]*/g,
];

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

// Raw literals: each must become a token in tokens.css; the count never grows.
function countLiterals({ name, key, patterns, homes, ext }) {
  const hits = [];
  for (const entry of readdirSync("src", { recursive: true })) {
    const file = join("src", entry).replaceAll("\\", "/");
    if (!ext.test(file) || homes.has(file)) continue;
    readFileSync(file, "utf8").split("\n").forEach((line, i) => {
      for (const pattern of patterns) {
        for (const m of line.matchAll(pattern)) hits.push(`${file}:${i + 1} ${m[0]}`);
      }
    });
  }
  const max = base[key];
  const ok = hits.length <= max;
  rows.push([name, `${hits.length} (max ${max})`, "outside tokens.css", ok]);
  if (!ok) {
    console.error(`${name} (make each a token in tokens.css):\n  ${hits.join("\n  ")}\n`);
    failures.push(name);
  }
  next[key] = Math.min(max, hits.length);
}
countLiterals({ name: "raw colours", key: "rawColours", patterns: [RAW_COLOUR], homes: COLOUR_HOMES, ext: /\.(vue|css|ts)$/ });
countLiterals({ name: "raw type", key: "rawType", patterns: RAW_TYPE, homes: TYPE_HOMES, ext: /\.(vue|css)$/ });

for (const [name, ratio, count, ok] of rows) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name.padEnd(20)} ${ratio.padEnd(28)} ${count}`);
}
if (failures.length > 0) {
  console.error(`\nRatchet failed: ${failures.join(", ")}. Coverage and duplication fail when percentage and count both got worse; raw colours and raw type when the count grew.`);
  process.exit(1);
}
if (JSON.stringify(next) !== JSON.stringify(base)) {
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`\n${BASELINE} tightened — commit it with this change.`);
}
