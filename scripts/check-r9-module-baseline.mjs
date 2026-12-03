import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const output = mkdtempSync(resolve('artifacts/r9-module-baseline-'));
const snapshot = join(output, 'scan.json');
const result = spawnSync(
  process.execPath,
  ['scripts/r9/scan-module-baseline.mjs', snapshot],
  {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  },
);
assert.equal(result.status, 0, result.stderr);
const actual = JSON.parse(readFileSync(snapshot, 'utf8'));
const frozen = JSON.parse(
  readFileSync('docs/refactoring/ROUND-09-MODULE-BASELINE.json', 'utf8'),
);
const map = readFileSync('docs/refactoring/ROUND-09-MODULE-MAP.md', 'utf8');
assert.deepEqual(
  actual.commands,
  frozen.commands,
  'Frozen command inventory drift',
);
assert.equal(frozen.cycleGroups.length, 4);
const edgeKey = (edge) => `${edge.from} -> ${edge.to}`;
const observedEdges = new Set(
  actual.cycles.flatMap((group) => group.edges.map(edgeKey)),
);
for (const group of [...frozen.cycleGroups, ...frozen.deferredCycles]) {
  for (const edge of group.edges)
    assert(observedEdges.has(edgeKey(edge)), edgeKey(edge));
  for (const file of group.members) assert(map.includes(file), file);
}
for (const commands of Object.values(frozen.commands)) {
  for (const command of commands)
    assert(map.includes(`\`${command}\``), command);
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      acceptanceId: 'P53-02',
      passed: true,
      meaning:
        'Baseline inventory matches current sources; cycles remain; not a P55 dependency gate',
      frozenCycleGroups: 4,
      deferredCycleGroups: frozen.deferredCycles.length,
      commands: Object.fromEntries(
        Object.entries(frozen.commands).map(([key, value]) => [
          key,
          value.length,
        ]),
      ),
      sourceHashes: actual.sources,
    },
    null,
    2,
  ),
);
console.log(
  `PASS P53-02 baseline inventory (not dependency cleanup): ${output}`,
);
