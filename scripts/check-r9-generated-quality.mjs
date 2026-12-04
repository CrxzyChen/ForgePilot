import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Script } from 'node:vm';

const output = mkdtempSync(resolve('artifacts/r9-generated-quality-'));
const metadata = join(output, 'inputs.json');
const run = (label, args) => {
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  writeFileSync(
    join(output, label + '.log'),
    (result.stdout ?? '') + (result.stderr ?? ''),
  );
  assert.equal(
    result.status,
    0,
    `${label}: ${result.stdout}\n${result.stderr}`,
  );
};
run('regeneration', [
  'scripts/build-animation-root-host.mjs',
  '--check',
  '--metadata',
  metadata,
]);
const inputs = Object.keys(JSON.parse(readFileSync(metadata, 'utf8')).inputs);
assert(inputs.length > 0);
// The sampler also uses the shared animation error contract and matrix math.
const sharedInputs = new Set([
  'studio/contracts/animation-source.ts',
  'studio/engine-math/animation-math.ts',
]);
for (const path of inputs) {
  assert(
    (path.startsWith('studio/animation/') && /\.[jt]s$/u.test(path)) ||
      sharedInputs.has(path),
    'Unexpected root motion host input: ' + path,
  );
}
run('source-lint', [
  'node_modules/oxlint/bin/oxlint',
  'scripts/build-animation-root-host.mjs',
  ...inputs,
]);
const generated = 'studio/animation/animation-root-host.generated.js';
new Script(readFileSync(generated, 'utf8'), { filename: generated });
const hash = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      passed: true,
      policy:
        'Exact generated file is producer-owned, checked by byte-for-byte regeneration and syntax; all bundled handwritten inputs are linted. Existing root-host semantic/native regressions remain required separately.',
      sourceInputCount: inputs.length,
      sources: Object.fromEntries(
        [
          ...inputs,
          'scripts/build-animation-root-host.mjs',
          'scripts/check-r9-generated-quality.mjs',
          generated,
          '.oxlintrc.json',
          '.oxfmtrc.json',
        ].map((p) => [p, hash(p)]),
      ),
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ passed: true, sourceInputCount: inputs.length, output }),
);
