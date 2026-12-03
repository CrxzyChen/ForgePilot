import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

// Explicit input prevents accidentally using whichever unrelated fixture ran last.
assert(process.argv[2], 'Pass a successful R10 animation fixture directory');
const input = resolve(process.argv[2]);
const prior = JSON.parse(readFileSync(join(input, 'result.json'), 'utf8'));
assert.equal(prior.kind, 'r10-animation-fixture');
assert.equal(prior.correctness, 'PASS');
const executable = resolve('target/release/ai-game-player.exe');
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
assert.equal(
  prior.executableHash,
  hash(readFileSync(executable)),
  'Regenerate fixtures for current Player',
);
const root = mkdtempSync(resolve('artifacts/r10-resource-baseline-'));
const project = join(root, 'project');
cpSync(join(input, 'materials-4'), project, { recursive: true });
const snapshotPath = join(project, 'tick-30.json');
const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8'));
const draw = snapshot.payload.drawables[0];
const meshPath = join(project, draw.asset.projectPath);
const descriptor = JSON.parse(
  readFileSync(join(project, draw.animation.descriptorPath), 'utf8'),
);
const importedPath = join(project, descriptor.source.path);
const meshBytes = readFileSync(meshPath);
const importBytes = readFileSync(importedPath);
const runs = [];
function changedMetadata(bytes) {
  const changed = Buffer.from(bytes);
  const key = changed.indexOf(Buffer.from('"generator"'));
  assert(key >= 20, 'GLB must identify its generator');
  const colon = changed.indexOf(58, key + 11);
  const value = changed.indexOf(34, colon) + 1;
  assert(value > colon && changed[value] >= 65, 'Expected generator text');
  changed[value] = changed[value] === 88 ? 89 : 88;
  return changed;
}
const referenceHash = prior.runs
  .find((run) => run.materials === 4)
  .snapshots.find((sample) => sample.tick === 30).imageHash;
function run(name, expectedError) {
  const output = join(root, `${name}.png`);
  const started = performance.now();
  const child = spawnSync(
    executable,
    [
      '--render-snapshot',
      snapshotPath,
      '--asset-root',
      project,
      '--output',
      output,
      '--width',
      '1280',
      '--height',
      '720',
    ],
    { windowsHide: true, encoding: 'utf8', timeout: 90000 },
  );
  writeFileSync(join(root, `${name}.stdout.txt`), child.stdout ?? '');
  writeFileSync(join(root, `${name}.stderr.txt`), child.stderr ?? '');
  assert(!child.error, `${name}: ${child.error}`);
  if (expectedError) {
    assert.notEqual(child.status, 0, name);
    assert.match(child.stderr, expectedError, name);
    assert.equal(
      existsSync(output),
      false,
      'Failed render must not publish an image',
    );
  } else {
    assert.equal(child.status, 0, child.stderr);
    assert.equal(
      hash(readFileSync(output)),
      referenceHash,
      'Restored/unrelated resource must preserve exact image',
    );
  }
  runs.push({
    name,
    status: child.status,
    expected: expectedError ? 'REJECT' : 'RENDER',
    outcome: 'PASS',
    elapsedMs: performance.now() - started,
    meshHash: hash(
      readFileSync(existsSync(meshPath) ? meshPath : `${meshPath}.missing`),
    ),
    importedHash: hash(readFileSync(importedPath)),
  });
}
for (let repeat = 0; repeat < 3; repeat++) {
  run(`${repeat}-unchanged`);
  const tamperedMesh = changedMetadata(meshBytes);
  writeFileSync(meshPath, tamperedMesh);
  try {
    run(`${repeat}-changed-mesh`, /Published animation mesh changed/);
  } finally {
    writeFileSync(meshPath, meshBytes);
  }
  const tamperedImport = changedMetadata(importBytes);
  writeFileSync(importedPath, tamperedImport);
  try {
    run(`${repeat}-changed-import`, /Animation snapshot file changed/);
  } finally {
    writeFileSync(importedPath, importBytes);
  }
  renameSync(meshPath, `${meshPath}.missing`);
  try {
    run(`${repeat}-missing-mesh`, /(?:cannot find|找不到|os error 2)/i);
  } finally {
    renameSync(`${meshPath}.missing`, meshPath);
  }
  writeFileSync(
    join(project, 'unrelated.txt'),
    `unreferenced revision ${repeat}`,
  );
  run(`${repeat}-unrelated-change`);
  run(`${repeat}-restored`);
}
writeFileSync(
  join(root, 'result.json'),
  JSON.stringify(
    {
      kind: 'r10-resource-baseline',
      correctness: 'PASS',
      qualification: 'NOT_RUN',
      inputEvidence: input,
      inputReportHash: hash(readFileSync(join(input, 'result.json'))),
      executableHash: prior.executableHash,
      runnerHash: hash(readFileSync('scripts/check-r10-resource-baseline.mjs')),
      snapshotHash: hash(readFileSync(snapshotPath)),
      runs,
      limitations: [
        'Each render uses a new process: this does not test resident-cache invalidation',
        'No cancellation, device-generation, dependency-closure counters or 100-cycle memory qualification',
        'Animation source/mesh subset only; not all resource types',
      ],
    },
    null,
    2,
  ),
);
console.log(`PASS 18 resource boundary scenarios. Evidence: ${root}`);
