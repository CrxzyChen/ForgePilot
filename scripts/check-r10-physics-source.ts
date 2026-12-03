import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const base = resolve('artifacts/r10-physics-source-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  ...new Set(
    [
      ...nativeRuntimeEvidenceSources(),
      'crates/player/Cargo.toml',
      ...readdirSync('crates/player/src', { recursive: true })
        .filter(
          (file): file is string =>
            typeof file === 'string' && /\.(rs|wgsl)$/u.test(file),
        )
        .map((file) => join('crates/player/src', file)),
      'fixtures/engine/runtime/physics-source.json',
      'fixtures/engine/runtime/engine-policy-source.json',
      'docs/testing/R10-PHYSICS-SOURCE-v1.json',
      'docs/testing/R10-PHYSICS-DYNAMICS-v1.json',
      'docs/testing/R10-PHYSICS-COLLIDER-CONFIG-v1.json',
      'docs/testing/R10-PHYSICS-COMPONENT-POSE-v1.json',
      'docs/testing/R10-ENGINE-TYPE-AUTHORITY-v1.json',
      'docs/testing/R10-PHYSICS-SDK-QUERY-v1.json',
      'docs/testing/R10-PHYSICS-COMMAND-PREFLIGHT-v1.json',
      'docs/testing/R10-PHYSICS-SDK-MOTION-v1.json',
      'docs/testing/R10-PHYSICS-CAPSULE-v1.json',
      'docs/testing/R10-PHYSICS-CHARACTER-BODY-v1.json',
      'docs/testing/R10-PHYSICS-CHARACTER-COMMIT-v1.json',
      'docs/testing/R10-PHYSICS-SDK-CHARACTER-v1.json',
      'docs/testing/R10-ENGINE-STRUCTURAL-OWNERSHIP-v1.json',
      'docs/testing/R10-PHYSICS-SDK-DESTROY-v1.json',
      'docs/testing/R10-PHYSICS-SDK-DESTROY-v2.json',
      'docs/testing/R10-PHYSICS-CONFIGURED-BIRTH-v1.json',
      'docs/testing/R10-PHYSICS-PREFAB-v1.json',
      'scripts/check-r10-physics-source.ts',
    ].map((file) => resolve(file)),
  ),
].sort();
const fingerprint = () =>
  Object.fromEntries(
    files.map((file) => [
      file,
      createHash('sha256').update(readFileSync(file)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
writeFileSync(
  join(output, 'source-hashes.json'),
  JSON.stringify(hashes, null, 2),
);
const suites = [
  {
    name: 'core',
    args: ['test', '--locked', '-p', 'ai-game-physics', '--lib'],
    passed: 37,
    ignored: 0,
  },
  {
    name: 'host',
    args: ['test', '--locked', '-p', 'ai-game-runtime', '--lib'],
    passed: 221,
    ignored: 6,
  },
  {
    name: 'adapter',
    args: [
      'test',
      '--locked',
      '-p',
      'ai-game-runtime',
      '--bin',
      'game-runtime',
    ],
    passed: 7,
    ignored: 0,
  },
  {
    name: 'player',
    args: [
      'test',
      '--locked',
      '-p',
      'ai-game-player',
      '--bin',
      'ai-game-player',
      'native_player_save',
    ],
    passed: 5,
    ignored: 0,
  },
];
const results: unknown[] = [];
try {
  for (const suite of suites) {
    console.log(`Running ${suite.name} source physics checks`, output);
    const result = spawnSync('cargo', suite.args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 300_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const log = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    writeFileSync(join(output, `${suite.name}.txt`), log);
    results.push({
      ...suite,
      exitCode: result.status,
      logSha256: createHash('sha256').update(log).digest('hex'),
    });
    assert.equal(result.status, 0, String(result.error ?? log));
    const summary = result.stdout.match(
      /test result: ok\. (\d+) passed; 0 failed; (\d+) ignored/u,
    );
    assert(summary);
    assert.equal(Number(summary[1]), suite.passed);
    assert.equal(Number(summary[2]), suite.ignored);
  }
  assert.deepEqual(fingerprint(), hashes, 'Source changed during verification');
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'PASS',
        qualification: 'NOT_RUN',
        hashes,
        hashesVerified: true,
        results,
        scope:
          'Source-selected physics admission, guest query/motion/character/destruction, compiled physical Prefab birth/authority/rollback and shared host/Player correctness; six existing fixture-dependent library tests remain ignored. This runner does not prove ordinary project delivery, physical saves, window rendering or performance qualification.',
      },
      null,
      2,
    ),
  );
  console.log('PASS source-selected native physics', output);
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        qualification: 'NOT_RUN',
        hashes,
        results,
        error: String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
