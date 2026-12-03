import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

assert(
  process.argv[2],
  'Usage: node scripts/verify-r10-player-save.mjs <run-directory>',
);
const directory = resolve(process.argv[2]);
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const hash = (path) => digest(readFileSync(path));
const reportPath = join(directory, 'result.json');
const report = read(reportPath);
assert.equal(report.status, 'PASS');
assert.equal(
  report.failure,
  null,
  'An empty failure string is still an exception',
);
assert.equal(report.qualification, 'NOT_RUN');
const dimensions = report.navigation ? ['3d', 'mixed'] : ['2d', '3d'];
const ticks = report.navigation ? [11, 202, 203] : [1, 2, 3];
const continued = report.navigation ? 32 : 9;
assert.equal(report.cases.length, 6);
assert.deepEqual(
  report.cases.map((row) => [row.dimension, row.savedTick]),
  dimensions.flatMap((dimension) => ticks.map((tick) => [dimension, tick])),
);
const verifyHashes = (hashes) => {
  assert(Object.keys(hashes).length > 0);
  for (const [path, expected] of Object.entries(hashes))
    assert.equal(hash(path), expected, path);
};
verifyHashes(report.hashes);
assert.equal(hash(report.binary.path), report.binary.sha256);
const studio = read(report.studioEvidence);
assert.equal(studio.status, 'PASS');
verifyHashes(studio.hashes);
const studioRoot = resolve(report.studioEvidence, '..');
for (const row of report.cases) {
  assert.equal(row.finalTick, row.savedTick + continued);
  assert.equal(row.studioAndWorkerMatch, true);
  assert.deepEqual(
    row.processes.map((p) => p.stage),
    ['writer', 'reader'],
  );
  assert.equal(new Set(row.processes.map((p) => p.pid)).size, 2);
  assert(
    row.processes.every(
      (p) => Number.isSafeInteger(p.pid) && p.pid > 0 && p.exitCode === 0,
    ),
  );
  const data = join(
    directory,
    `${row.dimension}-${row.savedTick}`,
    row.dimension,
  );
  for (const [file, expected] of Object.entries(row.artifacts))
    assert.equal(hash(join(data, file)), expected);
  const trace = read(join(data, 'trace.json'));
  assert.deepEqual(
    trace.map((entry) => entry.tick),
    Array.from({ length: continued }, (_, i) => row.savedTick + i + 1),
  );
  const checkpoint = readFileSync(join(data, 'expected.bin'));
  assert.equal(digest(checkpoint), trace.at(-1).checkpointHash);
  assert.deepEqual(read(join(data, 'expected.json')), {
    components: trace.at(-1).components,
    payload: trace.at(-1).payload,
  });
  for (const host of ['direct', 'worker']) {
    const segment = report.navigation ? 'save' : 'prefab';
    const reference = read(
      join(
        studioRoot,
        `${row.dimension}-${host}-${segment}-${row.savedTick}`,
        'reference.json',
      ),
    );
    assert.equal(
      digest(
        JSON.stringify([
          reference.formatVersion,
          reference.gameId,
          reference.dataVersion,
          reference.payload,
        ]),
      ),
      reference.sha256,
    );
    const payload = JSON.parse(reference.payload);
    assert.deepEqual(
      checkpoint,
      Buffer.from(payload.checkpoint.base64, 'base64'),
    );
  }
  if (report.definitionCheck) {
    const rejection = read(join(data, 'definition-rejection.json'));
    assert.equal(rejection.status, 'PASS');
    assert.match(rejection.error, /SDK_PHYSICS_CHECKPOINT_INVALID/);
    for (const field of [
      'sessionPreserved',
      'solverPreserved',
      'presentationPreserved',
      'originalSlotPreserved',
    ])
      assert.equal(rejection[field], true);
  }
}
const summary = {
  status: 'PASS',
  qualification: 'NOT_RUN',
  cases: report.cases.length,
  navigation: report.navigation,
  definitionCheck: report.definitionCheck,
  continuedTicks: continued,
  sourceHashesVerified: true,
  resultSha256: hash(reportPath),
  studioResultSha256: hash(report.studioEvidence),
  verifierSha256: hash(fileURLToPath(import.meta.url)),
  scope:
    'Completed process matrix, recorded trace and final checkpoint parity, current explicit source/binary/artifact hashes. Not actual window or installed release qualification.',
};
writeFileSync(
  join(directory, 'verified-summary.json'),
  JSON.stringify(summary, null, 2) + '\n',
  { flag: 'wx' },
);
console.log(JSON.stringify(summary));
