import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
type Receipt = {
  status: string;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
  cases: Array<{ id: string; status: string }>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
};
type Case = { name: string; status: string; target: string };
type Rust = {
  status: string;
  hashes: Record<string, string>;
  binaries: Record<string, string>;
  changedInputs: unknown[];
  runs: Array<{
    exit: number;
    log: string;
    cases: Case[];
    summaries: Array<{ failed: number; filtered: number }>;
  }>;
};
const [rustPath, deliveryPath, studioPath, authoringPath] =
  process.argv.slice(2);
assert(
  rustPath && deliveryPath && studioPath && authoringPath,
  'Pass current Rust, public delivery, Studio and authoring receipts',
);
const originalRustPath =
  'artifacts/r10-architecture/rust-regression/run-2L0m9e/result.json';
const uiPath =
  'artifacts/engine-functional/R16/project10-ui-delivery/run-Fy56l5/result.json';
const sdkPath =
  'artifacts/r10-native-sdk-description-v2/run-5uEfBw/result.json';
const baselines = [
  'artifacts/engine-functional/R16/public-audio2-baseline/run-m0c9bY/result.json',
  'artifacts/engine-functional/R16/public-audio2-authoring-baseline/run-QKWooy/result.json',
];
const rustFailures = ['run-Za3Ycs', 'run-VPok5J', 'run-r3WqeM'].map(
  (p) => `artifacts/r10-architecture/rust-regression/${p}/result.json`,
);
const studioFailure =
  'artifacts/engine-functional/R16/public-audio2-studio/run-8UoImw/result.json';
const exportFailure =
  'artifacts/engine-functional/R16/public-audio2-delivery/run-raHk4Y/result.json';
const base = resolve('artifacts/engine-functional/r16-public-audio2-checks');
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  artifacts: string[] = [];
function hashes(values: Record<string, string>) {
  for (const [p, h] of Object.entries(values)) assert.equal(hashFile(p), h, p);
  return Object.keys(values).length;
}
function successful(path: string, count: number) {
  const r = readJson<Receipt>(path);
  assert.equal(r.status, 'PASS');
  assert.equal(r.cases.length, count);
  assert(r.cases.every((c) => c.status === 'PASS'));
  assert.equal(r.failures.length + r.skips.length + r.changedInputs.length, 0);
  return {
    path,
    cases: count,
    sources: hashes(r.hashes),
    artifacts: hashes(r.artifactHashes),
  };
}
async function command(name: string, args: string[]) {
  const child = spawn(process.execPath, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (data) => {
    stdout += data;
  });
  child.stderr.on('data', (data) => {
    stderr += data;
  });
  const timer = setTimeout(() => child.kill(), 180000);
  const exit = await new Promise<number | null>((yes, no) => {
    child.once('exit', yes);
    child.once('error', no);
  }).finally(() => clearTimeout(timer));
  const path = join(out, name + '.json');
  writeFileSync(path, JSON.stringify({ args, exit, stdout, stderr }, null, 2));
  artifacts.push(path);
  assert.equal(exit, 0, stdout + stderr);
  return { path, stdout };
}
const inputs = [
  process.argv[1]!,
  ...nativeRuntimeEvidenceSources(),
  rustPath,
  originalRustPath,
  deliveryPath,
  studioPath,
  authoringPath,
  uiPath,
  sdkPath,
  ...baselines,
  ...rustFailures,
  studioFailure,
  exportFailure,
  'docs/design/R16-PUBLIC-AUDIO2-DELIVERY-CONTRACT.json',
  'studio/workspace/scene-authoring-service.ts',
  'studio/workspace/runtime-control-service.ts',
  'studio/workspace/runtime-project-test-service.ts',
  'scripts/engine/check-r16-public-audio2-delivery.ts',
  'scripts/engine/check-r16-public-audio2-studio.ts',
  'scripts/engine/check-r16-public-audio2-authoring.ts',
  'scripts/engine/audio2-public-fixture.ts',
  'templates/sdk/AGENTS.fragment.md',
  'templates/sdk/files/.agents/skills/author-gameplay-feature/SKILL.md',
  'templates/sdk/files/.agents/skills/author-gameplay-feature/references/audio.md',
  'templates/sdk/files/.agents/skills/author-gameplay-feature/references/audio2.md',
];
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'public-audio2-checks',
  'CURRENT_PUBLIC_ADMISSION_AUTHORING_STUDIO_NOT_PHYSICAL_WINDOW_OR_PERFORMANCE_ACCEPTANCE',
  [
    {
      id: 'immutable-preimplementation-public-and-authoring-failure-baselines',
      run() {
        return baselines.map((path, index) => {
          const r = readJson<Receipt>(path);
          assert.equal(r.status, 'FAIL');
          assert.equal(r.cases.length, index === 0 ? 2 : 1);
          assert.equal(r.failures.length, r.cases.length);
          for (const [source, snapshot] of Object.entries(r.sourceSnapshots))
            assert.equal(
              hashFile(join(dirname(path), snapshot)),
              r.hashes[source],
              source,
            );
          return {
            path,
            cases: r.cases.length,
            immutableInputs: Object.keys(r.sourceSnapshots).length,
          };
        });
      },
    },
    {
      id: 'original980-rust-identities-assertion-files-and-five-new-cases',
      run() {
        const r = readJson<Rust>(rustPath),
          old = readJson<Rust>(originalRustPath);
        assert.equal(r.status, 'PASS');
        assert.equal(r.changedInputs.length, 0);
        hashes(r.hashes);
        hashes(r.binaries);
        const all = r.runs.flatMap((run) => {
          assert.equal(run.exit, 0);
          assert(
            run.summaries.every((s) => s.failed === 0 && s.filtered === 0),
          );
          artifacts.push(run.log);
          return run.cases;
        });
        const previous = old.runs.flatMap((run) => run.cases);
        assert.equal(previous.length, 980);
        assert.equal(all.length, 985);
        const key = (c: Case) => `${c.target}:${c.name}`,
          current = new Map(all.map((c) => [key(c), c.status]));
        assert.equal(current.size, all.length);
        for (const c of previous)
          assert.equal(current.get(key(c)), c.status, key(c));
        const tests = Object.fromEntries(
          Object.entries(old.hashes).filter(
            ([p]) =>
              p.startsWith('crates/') &&
              /(?:_tests?\.rs|[/\\]tests[/\\].*\.rs|[/\\]tests\.rs)$/u.test(p),
          ),
        );
        const assertions = hashes(tests);
        assert.equal(all.filter((c) => c.status === 'ok').length, 873);
        assert.equal(
          all.filter((c) => c.status.startsWith('ignored')).length,
          112,
        );
        return {
          total: 985,
          passed: 873,
          ignoredUnaccepted: 112,
          priorPreserved: 980,
          unchangedTestFiles: assertions,
        };
      },
    },
    {
      id: 'retained-fixture-and-real-studio-failures',
      run() {
        const retained = [];
        for (const path of rustFailures) {
          const r = readJson<Rust>(path);
          assert.equal(r.status, 'FAIL');
          assert.equal(
            r.runs.flatMap((v) => v.cases).filter((c) => c.status === 'FAILED')
              .length,
            1,
          );
          const snapshot = readJson<{
            source: string;
            snapshot: string;
            sha256: string;
          }>(join(dirname(path), 'failure-snapshot.json'));
          assert.equal(hashFile(snapshot.snapshot), snapshot.sha256);
          assert.equal(
            snapshot.sha256,
            r.hashes[snapshot.source.replaceAll('\\', '/')],
          );
          retained.push({ path, snapshot: snapshot.snapshot });
          artifacts.push(
            snapshot.snapshot,
            join(dirname(path), 'failure-snapshot.json'),
          );
        }
        for (const path of [studioFailure, exportFailure]) {
          const r = readJson<Receipt>(path);
          assert.equal(r.status, 'FAIL');
          const snapshots = readJson<{
            sources: Array<{
              source: string;
              snapshot: string;
              sha256: string;
            }>;
          }>(join(dirname(path), 'failure-snapshots.json'));
          for (const s of snapshots.sources) {
            assert.equal(hashFile(s.snapshot), s.sha256);
            if (r.hashes[s.source]) assert.equal(s.sha256, r.hashes[s.source]);
            artifacts.push(s.snapshot);
          }
          artifacts.push(join(dirname(path), 'failure-snapshots.json'));
          retained.push({ path, failedCases: r.failures.length });
        }
        return retained;
      },
    },
    {
      id: 'current-public-source-player-studio-mcp-and-original-ui-sdk-evidence',
      run() {
        const records = [
          successful(deliveryPath, 6),
          successful(studioPath, 4),
          successful(authoringPath, 3),
          successful(uiPath, 5),
        ];
        const sdk = readJson<{
          status: string;
          hashes: Record<string, string>;
          operations: unknown;
        }>(sdkPath);
        assert.equal(sdk.status, 'PASS');
        hashes(sdk.hashes);
        return {
          records,
          originalSdk: { path: sdkPath, operations: sdk.operations },
          physicalWindow: 'NOT_RUN',
          combinedPerformance: 'NOT_RUN',
        };
      },
    },
    {
      id: 'historical-unavailability-assertions-preserved-without-current-pass-claim',
      run() {
        return [
          [
            'artifacts/engine-functional/R16/audio2-compiler/run-1vbFgJ/result.json',
            'scripts/engine/check-r16-audio2-compiler.ts',
          ],
          [
            'artifacts/engine-functional/R16/audio2-runtime/run-g4XbAc/result.json',
            'scripts/engine/check-r16-audio2-runtime.ts',
          ],
        ].map(([path, script]) => {
          const r = readJson<Receipt>(path!);
          const key = Object.keys(r.hashes).find((p) =>
            p.replaceAll('\\', '/').endsWith(script!),
          );
          assert(key);
          assert.equal(hashFile(script!), r.hashes[key]);
          assert(
            readFileSync(script!, 'utf8').includes(
              '/audio2 remains unavailable/',
            ),
          );
          return {
            path,
            script,
            assertions: 'BYTE_UNCHANGED',
            currentExecution: 'NOT_RUN_HISTORICAL_UNAVAILABILITY_ASSERTION',
            replacement: deliveryPath,
          };
        });
      },
    },
    {
      id: 'complete-typescript',
      run: () =>
        command('types', ['node_modules/typescript/bin/tsc', '--noEmit']),
    },
    {
      id: 'targeted-lint',
      run: () =>
        command('lint', [
          'node_modules/oxlint/bin/oxlint',
          'studio/compiler/native-audio.ts',
          'studio/compiler/native-audio-v2.ts',
          'studio/compiler/native-project-presentation-selection.ts',
          'studio/compiler/native-project-loader.ts',
          'studio/compiler/native-player-package.ts',
          'studio/capabilities/runtime-support.ts',
          'studio/capabilities/game-sdk-description.ts',
          'studio/contracts/component-definitions.ts',
          'studio/resource-validation/native-audio-v2.ts',
          'studio/workspace/runtime-control-service.ts',
          'studio/workspace/runtime-project-test-service.ts',
          'studio/workspace/scene-authoring-service.ts',
          'scripts/engine/check-r16-public-audio2-delivery.ts',
          'scripts/engine/check-r16-public-audio2-studio.ts',
          'scripts/engine/check-r16-public-audio2-authoring.ts',
          'scripts/engine/check-r16-public-audio2-checks.ts',
          'scripts/engine/audio2-public-fixture.ts',
        ]),
    },
    {
      id: 'actual-typescript-and-cargo-dependency-guard',
      async run() {
        const result = await command('guard', [
          'scripts/check-r10-architecture-guard.ts',
        ]);
        const directory = result.stdout
          .match(/PASS P68-01: 4\/4 actual cases; (.+)/u)?.[1]
          ?.trim();
        assert(directory);
        const path = join(directory, 'result.json');
        const r = readJson<{
          status: string;
          cases: Array<{ status: string }>;
        }>(path);
        assert.equal(r.status, 'PASS');
        assert.equal(r.cases.length, 4);
        assert(r.cases.every((c) => c.status === 'PASS'));
        artifacts.push(path);
        return { ...result, report: path, cases: 4 };
      },
    },
  ],
  inputs,
  () => [...new Set(artifacts)],
);
