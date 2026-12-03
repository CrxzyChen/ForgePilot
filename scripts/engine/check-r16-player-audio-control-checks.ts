import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
type Case = { name: string; target: string; status: string };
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
type Receipt = {
  status: string;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
  cases: Array<{ status: string; id: string }>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
};
const [rustPath, physicalPath, tracePath] = process.argv.slice(2);
assert(
  rustPath && physicalPath && tracePath,
  'Pass current Rust, host loopback and real Runtime trace receipts',
);
const rust = readJson<Rust>(rustPath),
  physical = readJson<Receipt>(physicalPath),
  trace = readJson<Receipt>(tracePath);
const priorPath =
  'artifacts/r10-architecture/rust-regression/run-n5ryAI/result.json';
const prior = readJson<Rust>(priorPath);
const baselinePath =
  'artifacts/engine-functional/R16/player-audio-control-baseline/run-K853Kg/result.json';
const baseline = readJson<Receipt>(baselinePath);
const uiPaths = [
  'artifacts/engine-functional/R16/studio-audio-ui-dpi-1/run-WPU904/result.json',
  'artifacts/engine-functional/R16/studio-audio-ui-dpi-1.5/run-4BfkCq/result.json',
  'artifacts/engine-functional/R16/studio-audio-ui-dpi-2/run-7ztdLL/result.json',
];
const ui = uiPaths.map((p) => readJson<Receipt>(p));
const base = resolve(
  'artifacts/engine-functional/r16-player-audio-control-checks',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  files: string[] = [];
function verify(hashes: Record<string, string>) {
  for (const [path, hash] of Object.entries(hashes))
    assert.equal(hashFile(path), hash, path);
  return Object.keys(hashes).length;
}
function successful(r: Receipt, count: number) {
  assert.equal(r.status, 'PASS');
  assert.equal(r.cases.length, count);
  assert(r.cases.every((c) => c.status === 'PASS'));
  assert.equal(r.failures.length + r.skips.length + r.changedInputs.length, 0);
  return {
    sources: verify(r.hashes),
    artifacts: verify(r.artifactHashes),
    cases: count,
  };
}
async function command(id: string, args: string[]) {
  const child = spawn(process.execPath, args, {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '',
    stderr = '';
  child.stdout.on('data', (d) => {
    stdout += d;
  });
  child.stderr.on('data', (d) => {
    stderr += d;
  });
  const timer = setTimeout(() => child.kill(), 180000);
  const exit = await new Promise<number | null>((yes, no) => {
    child.once('error', no);
    child.once('exit', yes);
  }).finally(() => clearTimeout(timer));
  const path = join(out, id + '.json');
  writeFileSync(path, JSON.stringify({ args, exit, stdout, stderr }, null, 2));
  files.push(path);
  assert.equal(exit, 0, stdout + stderr);
  return { path, stdout };
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio-control-checks',
  'CURRENT_CONTROL_FRONT_DOOR_NOT_PUBLIC_PROJECT_ACCEPTANCE',
  [
    {
      id: 'immutable-ordinary-entry-failure-baseline',
      run() {
        assert.equal(baseline.status, 'FAIL');
        assert.equal(baseline.cases.length, 1);
        assert.equal(baseline.failures.length, 1);
        for (const [source, snapshot] of Object.entries(
          baseline.sourceSnapshots,
        ))
          assert.equal(
            hashFile(join(dirname(baselinePath), snapshot)),
            baseline.hashes[source],
          );
        return {
          path: baselinePath,
          snapshots: Object.keys(baseline.sourceSnapshots).length,
          staticMissingEntryOnly: true,
        };
      },
    },
    {
      id: 'full-rust-original973-identities-and-seven-control-tests',
      run() {
        assert.equal(rust.status, 'PASS');
        assert.equal(rust.changedInputs.length, 0);
        verify(rust.hashes);
        verify(rust.binaries);
        const cases = rust.runs.flatMap((r) => {
          assert.equal(r.exit, 0);
          assert(r.summaries.every((s) => s.failed === 0 && s.filtered === 0));
          files.push(r.log);
          return r.cases;
        });
        const key = (c: Case) => `${c.target}:${c.name}`;
        const current = new Map(cases.map((c) => [key(c), c.status]));
        assert.equal(current.size, cases.length);
        const previous = prior.runs.flatMap((r) => r.cases);
        assert.equal(previous.length, 973);
        for (const c of previous)
          assert.equal(current.get(key(c)), c.status, key(c));
        const originals = Object.fromEntries(
          Object.entries(prior.hashes).filter(
            ([path]) =>
              path.replaceAll('\\', '/').startsWith('crates/player/src/') &&
              path.endsWith('_tests.rs'),
          ),
        );
        const originalTestFiles = verify(originals);
        assert.equal(cases.length, 980);
        assert.equal(cases.filter((c) => c.status === 'ok').length, 868);
        assert.equal(
          cases.filter((c) => c.status.startsWith('ignored')).length,
          112,
        );
        const added = cases.filter((c) =>
          c.name.startsWith('native_audio_stdio::tests::'),
        );
        assert.equal(added.length, 7);
        assert(added.every((c) => c.status === 'ok'));
        return {
          path: rustPath,
          passed: 868,
          ignoredUnaccepted: 112,
          originalTestFiles,
          newCases: added,
        };
      },
    },
    {
      id: 'fresh-actual-host-loopback-and-runtime-trace',
      run() {
        return {
          host: { path: physicalPath, ...successful(physical, 2) },
          trace: { path: tracePath, ...successful(trace, 4) },
          ordinaryProject: false,
          distinctEndpointSwitch: false,
        };
      },
    },
    {
      id: 'unchanged-injected-studio-hook-three-dpi-evidence',
      run() {
        return ui.map((r, i) => ({
          path: uiPaths[i],
          ...successful(r, 1),
          scope:
            'Unchanged actual Hook/toolbar/WebAudio sources and fixed injected publication; no current full ordinary Studio or performance claim.',
        }));
      },
    },
    {
      id: 'full-host-types',
      run: () =>
        command('types', [
          'node_modules/typescript/bin/tsc',
          '--noEmit',
          '--pretty',
          'false',
        ]),
    },
    {
      id: 'new-control-evidence-lint',
      run: () =>
        command('lint', [
          'node_modules/oxlint/bin/oxlint',
          process.argv[1]!,
          'scripts/engine/check-r16-player-audio-control-baseline.ts',
        ]),
    },
    {
      id: 'actual-typescript-cargo-dependency-guard',
      run: () => command('guard', ['scripts/check-r10-architecture-guard.ts']),
    },
  ],
  [
    process.argv[1]!,
    'scripts/engine/check-r16-player-audio-control-baseline.ts',
    'docs/design/R16-PLAYER-AUDIO-CONTROL-CONTRACT.json',
    ...nativeRuntimeEvidenceSources(),
    ...uiPaths,
    rustPath,
    priorPath,
    baselinePath,
    physicalPath,
    tracePath,
  ],
  () => files,
);
