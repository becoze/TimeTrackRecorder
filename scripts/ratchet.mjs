// Quality ratchet (V3.3 T35) — the coverage and duplication steps of `npm run check`.
//
// Each metric passes when its percentage holds OR its absolute count did not get worse.
// Ratios alone fail when a task deletes well-tested or unique code (the count improves,
// the percentage drops); counts alone would block deletions that lower coverage of the rest.
// Baselines in ratchet.json only ever move toward the target.
import { readFileSync, writeFileSync } from "node:fs";

const BASELINE = "ratchet.json";
const COVERAGE = "coverage/coverage-summary.json";
const DUPLICATION = ".reports/jscpd/jscpd-report.json";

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

for (const [name, ratio, count, ok] of rows) {
  console.log(`${ok ? "ok  " : "FAIL"} ${name.padEnd(20)} ${ratio.padEnd(28)} ${count}`);
}
if (failures.length > 0) {
  console.error(`\nRatchet failed: ${failures.join(", ")} got worse in both percentage and count.`);
  process.exit(1);
}
if (JSON.stringify(next) !== JSON.stringify(base)) {
  writeFileSync(BASELINE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`\n${BASELINE} tightened — commit it with this change.`);
}
