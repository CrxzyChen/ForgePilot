import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { digest, readJson, walk } from './architecture-inventory.ts';

export const rustRoots = [
  'engine-core',
  'engine-world',
  'engine-script-quickjs',
  'engine-runtime',
  'engine-interaction',
  'engine-presentation',
  'engine-application',
  'servers/physics',
  'servers/navigation',
  'servers/animation',
  'servers/resources',
  'servers/rendering',
  'servers/text',
  'servers/audio',
  'servers/storage',
  'servers/networking',
  'servers/media',
  'ui-host',
  'ui',
  'player',
  'platform/drivers/wait',
  'platform/api',
  'platform/drivers',
].map((name) => 'crates/' + name);
export function rustInputs() {
  return [
    'Cargo.toml',
    'Cargo.lock',
    'third-party/ai-game-sans-sc/AIGameSansSC.ttf',
    'third-party/noto-sans-sc/NotoSansSC.ttf',
    'rust-toolchain.toml',
    '.cargo/config.toml',
    'scripts/r10/architecture-rust-regression.ts',
    'studio/runtime-host/native-clock/Cargo.toml',
    'studio/runtime-host/native-clock/src/main.rs',
    'studio/electron/native-launcher/Cargo.toml',
    'studio/electron/native-launcher/src/main.rs',
    'schemas/native-sprite2d-component.json',
    'schemas/native-directional-light-component.json',
    'schemas/native-material-component.json',
    'schemas/native-mesh-lod-component.json',
    'schemas/native-shape2d-component.json',
    'schemas/native-audio-voice-component.json',
    'schemas/native-audio-bus-component.json',
    'schemas/native-audio-listener-component.json',
    'schemas/native-audio-emitter-component.json',
    ...rustRoots.flatMap((root) => walk(root)),
    ...[
      'third-party/rapier2d',
      'third-party/rapier3d',
      'third-party/parry3d',
      'third-party/recastnavigation-rs',
      'third-party/cpal',
      'third-party/accesskit-windows',
      'third-party/accesskit-atspi-common',
      'third-party/accesskit-macos',
    ].flatMap((root) => walk(root, root.startsWith('third-party/accesskit-') ? ['target'] : [])),
    ...walk('fixtures/engine'),
  ];
}
function fingerprint() {
  return Object.fromEntries(
    rustInputs().map((path) => [path, digest(readFileSync(path))]),
  );
}
export function executeRustRegression() {
  mkdirSync('artifacts/r10-architecture/rust-regression', { recursive: true });
  const output = mkdtempSync('artifacts/r10-architecture/rust-regression/run-');
  const hashes = fingerprint();
  const staticArtifacts = resolve(output, 'static-resource-fixtures');
  mkdirSync(staticArtifacts, { recursive: true });
  const commands = [
    [
      'test',
      '--locked',
      '-p',
      'ai-game-core',
      '-p',
      'ai-game-world',
      '-p',
      'ai-game-script-quickjs',
      '-p',
      'ai-game-runtime',
      '-p',
      'ai-game-physics',
      '-p',
      'ai-game-navigation',
      '-p',
      'ai-game-animation',
      '-p',
      'ai-game-ui',
      '-p',
      'studio-host-clock',
      '-p',
      'studio-launcher',
      '--all-targets',
      '--no-fail-fast',
    ],
    [
      'test',
      '--locked',
      '-p',
      'ai-game-player',
      '--bin',
      'ai-game-player',
      '--',
      '--test-threads=1',
    ],
    [
      'build',
      '--locked',
      '-p',
      'ai-game-runtime',
      '--bin',
      'game-runtime',
      '-p',
      'ai-game-player',
      '--bin',
      'ai-game-player',
      '-p',
      'studio-host-clock',
      '--bin',
      'studio-host-clock',
      '-p',
      'studio-launcher',
      '--bin',
      'studio-launcher',
    ],
    [
      'test', '--locked', '--offline',
      '-p', 'ai-game-platform-api',
      '-p', 'ai-game-platform-drivers',
      '-p', 'ai-game-platform-wait',
      '--all-targets', '--no-fail-fast', '--', '--test-threads=1',
    ],
    [
      // Preserve the original Player pool tests' process-wide serial execution.
      'test', '--locked', '--offline', '-p', 'ai-game-resources',
      '--all-targets', '--no-fail-fast', '--', '--test-threads=1',
    ],
    [
      'test', '--locked', '--offline', '-p', 'ai-game-rendering',
      '--all-targets', '--no-fail-fast', '--', '--test-threads=1',
    ],
    [
      'test', '--locked', '--offline', '-p', 'ai-game-text',
      '--all-targets', '--no-fail-fast', '--', '--test-threads=1',
    ],
    [
      'test', '--locked', '--offline', '-p', 'ai-game-audio',
      '--all-targets', '--no-fail-fast', '--', '--test-threads=1',
    ],
    [
      'test', '--locked', '--offline', '-p', 'ai-game-storage',
      '--all-targets', '--no-fail-fast', '--', '--test-threads=1',
    ],
    [
      'test', '--locked', '--offline', '-p', 'ai-game-ui-host',
      '--all-targets', '--no-fail-fast', '--', '--test-threads=1',
    ],
    [
      'test', '--locked', '--offline', '-p', 'ai-game-presentation',
      '--all-targets', '--no-fail-fast', '--', '--test-threads=1',
    ],
    ['test', '--locked', '--offline', '-p', 'ai-game-application', '--all-targets', '--no-fail-fast', '--', '--test-threads=1'],
    ['test', '--locked', '--offline', '-p', 'ai-game-networking', '--all-targets', '--no-fail-fast', '--', '--test-threads=1'],
    ['test', '--locked', '--offline', '-p', 'ai-game-media', '--all-targets', '--no-fail-fast', '--', '--test-threads=1'],
  ];
  const runs = commands.map((args, index) => {
    const run = spawnSync('cargo', args, {
      encoding: 'utf8',
      timeout: 600_000,
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, AIGAME_STATIC_RESOURCE_ARTIFACTS: staticArtifacts },
    });
    const log = run.stdout + run.stderr;
    writeFileSync(join(output, `${index}.log`), log);
    const cases = [
      ...log.matchAll(/^test (.+) \.\.\. (ok|FAILED|ignored[^\r\n]*)$/gmu),
    ].map((match) => ({
      name: match[1]!,
      status: match[2]!,
      target: index === 1 ? 'player' : index === 3 ? 'platform' : index === 4 ? 'resources' : 'engine',
    }));
    const summaries = [
      ...log.matchAll(
        /test result: (?:ok|FAILED)\. (\d+) passed; (\d+) failed; (\d+) ignored; (\d+) measured; (\d+) filtered out/gmu,
      ),
    ].map((match) => ({
      passed: Number(match[1]),
      failed: Number(match[2]),
      ignored: Number(match[3]),
      measured: Number(match[4]),
      filtered: Number(match[5]),
    }));
    return {
      command: ['cargo', ...args],
      exit: run.status,
      error: run.error?.message,
      log: join(output, `${index}.log`),
      cases,
      summaries,
    };
  });
  const baseline = readJson(
    'artifacts/r10-architecture/rust-before/result.json',
  );
  const engineCases = runs[0]!.cases;
  const baselineCoverage = baseline.cases.map((item: { name: string }) => {
    const suffix = item.name.split('::').at(-1)!;
    const actual = engineCases.filter(
      (item) => item.name.split('::').at(-1) === suffix,
    );
    return {
      origin: item.name,
      current: actual.map((item) => item.name),
      status:
        actual.length === 1 && actual[0]!.status === 'ok' ? 'PASS' : 'FAIL',
    };
  });
  const changedInputs = Object.entries(hashes).filter(
    ([path, sha]) => digest(readFileSync(path)) !== sha,
  );
  const result = {
    identity: 'r10-architecture/1',
    status:
      runs.every(
        (run) =>
          run.exit === 0 &&
          !run.error &&
          run.summaries.every(
            (summary) => !summary.failed && !summary.filtered,
          ),
      ) &&
      baselineCoverage.every(
        (item: { status: string }) => item.status === 'PASS',
      ) &&
      !changedInputs.length
        ? 'PASS'
        : 'FAIL',
    runs,
    hashes,
    changedInputs,
    baselineCoverage,
    ignored: runs.flatMap((run) =>
      run.cases.filter((item) => item.status.startsWith('ignored')),
    ),
    versions: {
      rustc: spawnSync('rustc', ['--version'], {
        encoding: 'utf8',
      }).stdout.trim(),
      node: process.version,
    },
    binaries: Object.fromEntries(
      ['game-runtime.exe', 'ai-game-player.exe'].map((name) => [
        'target/debug/' + name,
        digest(readFileSync('target/debug/' + name)),
      ]),
    ),
    staticResourceArtifacts: staticArtifacts,
    qualification: 'NOT_EVALUATED',
    ignoredPolicy:
      'Original explicitly ignored device cases remain unaccepted; no GPU/window/performance claim.',
  };
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(result, null, 2) + '\n',
  );
  writeFileSync(
    'artifacts/r10-architecture/rust-regression/latest.json',
    JSON.stringify({ report: join(output, 'result.json') }) + '\n',
  );
  console.log(
    JSON.stringify({
      output,
      status: result.status,
      originalLibraryCoverage: baselineCoverage.length,
      ignored: result.ignored.length,
      cases: runs.map((run) => run.cases.length),
    }),
  );
  assert.equal(result.status, 'PASS', output);
  return result;
}
export function verifiedRustEvidence() {
  const { report } = readJson(
    'artifacts/r10-architecture/rust-regression/latest.json',
  );
  const result = readJson(report);
  assert(['PASS', 'FAIL'].includes(result.status));
  assert.deepEqual(result.changedInputs, []);
  for (const run of result.runs) {
    assert(!run.error, run.log);
    assert(run.exit === 0 || (run.exit === 101 && run.cases.some((item: { status: string }) => item.status === 'FAILED')), run.log);
    assert(run.summaries.every((summary: { filtered: number }) => summary.filtered === 0), run.log);
    assert.equal(run.summaries.reduce((n: number, summary: { passed: number; failed: number; ignored: number }) => n + summary.passed + summary.failed + summary.ignored, 0), run.cases.length, run.log);
    assert.equal(run.summaries.reduce((n: number, summary: { failed: number }) => n + summary.failed, 0), run.cases.filter((item: { status: string }) => item.status === 'FAILED').length, run.log);
  }
  assert.deepEqual(
    fingerprint(),
    result.hashes,
    'Rust regression inputs changed',
  );
  for (const [path, sha] of Object.entries(result.binaries))
    assert.equal(digest(readFileSync(path)), sha, path);
  assert.equal(result.baselineCoverage.length, 261);
  assert(
    result.baselineCoverage.every(
      (item: { status: string }) => item.status === 'PASS',
    ),
  );
  return { report, ...result, fullRegressionStatus: result.status, retainedFailures: result.runs.flatMap((run: { cases: Array<{ name: string; status: string }> }) => run.cases.filter(item => item.status === 'FAILED')) };
}

/** Whole-regression acceptance remains strict. Scoped domain evidence does not
 * establish this PASS and always reports the other domains' actual failures. */
export function verifiedRustRegression() {
  const result = verifiedRustEvidence();
  assert.equal(result.status, 'PASS');
  return result;
}
export function requireRustCases(names: string[]) {
  const result = verifiedRustEvidence();
  for (const name of names)
    assert(
      result.runs[0].cases.some(
        (item: { name: string; status: string }) =>
          item.name.endsWith('::' + name) && item.status === 'ok',
      ),
      `Missing actual Rust case: ${name}`,
    );
  return { report: result.report, cases: names, failures: 0, skips: 0, fullRegressionStatus: result.fullRegressionStatus, retainedFailures: result.retainedFailures };
}
