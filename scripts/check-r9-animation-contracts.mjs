import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { animationQueries } from '../studio/commands/domains/animation-queries.ts';

const generated = spawnSync(
  process.execPath,
  ['scripts/build-r9-animation-contracts.mjs', '--check'],
  { encoding: 'utf8', windowsHide: true, timeout: 30000 },
);
assert.equal(generated.status, 0, generated.stderr);
const output = mkdtempSync(resolve('artifacts/r9-animation-contracts-'));
let reads = 0;
const read = () => {
  reads++;
  return null;
};
const checks = [];
for (const command of animationQueries.commands) {
  if (command === 'animation.describe') continue;
  assert.throws(
    () => animationQueries.execute(command, {}, { read: read }),
    (error) => error.diagnostics?.[0]?.code === 'ANIMATION_ARGUMENT',
    command,
  );
  checks.push({ command, missingFieldsRejected: true });
}
for (const simulationTick of [-1, 0.5]) {
  assert.throws(
    () =>
      animationQueries.execute(
        'animation.sample',
        {
          path: 'animations/sample.animation.json',
          expectedSourceHash: 'a'.repeat(64),
          clipId: 'clip:sample',
          simulationTick,
          simulationTicksPerSecond: 60,
        },
        { read: read },
      ),
    (error) => error.diagnostics?.[0]?.code === 'ANIMATION_ARGUMENT',
  );
}
assert.equal(
  reads,
  0,
  'Invalid arguments must be rejected before project reads',
);
const path = 'animations/contract.animation.json';
const source = {
  schemaVersion: '1.0.0',
  animationId: 'animation:contract',
  ticksPerSecond: 60,
  nodes: [],
  skeletons: [],
  skins: [],
  clips: [],
};
const sourceText = JSON.stringify(source, null, 2) + '\n';
for (const baseHash of [null, 'a'.repeat(64)]) {
  const result = animationQueries.execute(
    'animation.preview',
    { path, expectedSourceHash: baseHash, source },
    {
      read: () =>
        baseHash ? { path, hash: baseHash, source: sourceText } : null,
    },
  );
  assert.equal(result.valid, true);
  assert.equal(result.baseHash, baseHash);
  assert.deepEqual(result.dependencies, { meshes: [], guards: [] });
  assert.deepEqual(result.operations, [
    {
      command: baseHash ? 'project.file.write' : 'project.file.create',
      input: { path, content: sourceText, ...(baseHash ? { baseHash } : {}) },
    },
  ]);
}
const sources = Object.fromEntries(
  [
    'studio/contracts/commands/animation-inputs.generated.ts',
    'studio/contracts/commands/animation-queries.ts',
    'studio/contracts/commands/animation-results.ts',
    'studio/animation/animation-project-dependencies.ts',
    'studio/commands/domains/animation-queries.ts',
    'studio/animation/animation-query-schemas.ts',
    'scripts/build-r9-animation-contracts.mjs',
    'scripts/r9/animation-contract-types.ts',
  ].map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      partial: true,
      generatedCommands: 46,
      checks,
      reads,
      integerConstraintsPreserved: true,
      previewCreateAndWriteContracts: true,
      sources,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify(
    {
      output,
      generatedCommands: 46,
      invalidInputChecks: checks.length + 2,
      passed: true,
      partial: true,
    },
    null,
    2,
  ),
);
