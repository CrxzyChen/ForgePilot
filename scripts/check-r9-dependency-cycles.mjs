import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
const output = mkdtempSync(resolve('artifacts/r9-dependency-cycles-'));
const scanPath = join(output, 'scan.json');
const run = spawnSync(
  process.execPath,
  ['scripts/r9/scan-module-baseline.mjs', scanPath],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 },
);
assert.equal(run.status, 0, run.stderr);
const scan = JSON.parse(readFileSync(scanPath, 'utf8'));
const frozen = JSON.parse(
  readFileSync('docs/refactoring/ROUND-09-MODULE-BASELINE.json', 'utf8'),
);
assert.equal(frozen.cycleGroups.length, 4);
const checks = frozen.cycleGroups.map((group, index) => ({
  id: `C${index + 1}`,
  members: group.members,
  remaining: scan.cycles.filter((cycle) =>
    cycle.members.some((member) => group.members.includes(member)),
  ),
}));
const passed = checks.every((check) => check.remaining.length === 0);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed,
      checks,
      remainingOutsideFrozenGroups: scan.cycles,
      node: process.version,
      platform: process.platform,
      scan: scanPath,
      sources: scan.sources,
    },
    null,
    2,
  ),
);
assert(passed, JSON.stringify(checks));
console.log(
  JSON.stringify(
    {
      passed: true,
      frozenCyclesRemoved: 4,
      remainingOutsideFrozenGroups: scan.cycles.length,
      output,
    },
    null,
    2,
  ),
);
