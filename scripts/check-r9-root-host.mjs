import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const output = mkdtempSync(resolve('artifacts/r9-root-host-'));
const runs = [];
function run(args) {
  const result = spawnSync(process.execPath, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 30000,
  });
  runs.push({
    args,
    exitCode: result.status,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout;
}
run(['scripts/build-animation-root-host.mjs', '--check']);
const log = run(['scripts/check-p49-root-motion.ts']);
const directory = log.trim().split(': ').at(-1);
const path = join(directory, 'root-motion.json');
const crossfadeLog = run(['scripts/check-p49-root-motion-crossfade.ts', path]);
const layerFixture = join(
  crossfadeLog.trim().split(': ').at(-1),
  'result.json',
);
run(['scripts/check-p49-layer-root-motion.ts', layerFixture]);
run(['scripts/check-p49-layer-root-motion.ts', layerFixture, '--rotation']);
const fixture = JSON.parse(readFileSync(path, 'utf8'));
const generated = readFileSync(
  'studio/animation/animation-root-host.generated.js',
  'utf8',
);
const context = vm.createContext({});
vm.runInContext(generated, context, { timeout: 5000 });
context.fixture = fixture;
const observed = vm.runInContext(
  `fixture.cases.map(item => AnimationRootMotionHost.sampleAnimationRootMotion(fixture.source, item.state, fixture.target, item.from, item.to))`,
  context,
  { timeout: 5000 },
);
assert.deepEqual(
  JSON.parse(JSON.stringify(observed)),
  fixture.cases.map((item) => item.expected),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      acceptanceId: 'P53-03',
      passed: true,
      generatedSha256: createHash('sha256').update(generated).digest('hex'),
      generatedHostCases: fixture.cases.length,
      fixture: path,
      runs,
      limitation:
        'Generated JavaScript executed in isolated VM; no rebuilt native QuickJS/Player acceptance claimed.',
    },
    null,
    2,
  ),
);
console.log(
  `PASS generated host parity and existing layer translation/rotation checks: ${output}`,
);
