import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
type Case = { name: string; target: string; status: string };
type Rust = {
  status: string;
  hashes: Record<string, string>;
  binaries: Record<string, string>;
  changedInputs: unknown[];
  ignored: Case[];
  runs: Array<{
    exit: number;
    error?: string;
    log: string;
    cases: Case[];
    summaries: Array<{ failed: number; filtered: number }>;
  }>;
};
type Receipt = {
  task: string;
  status: string;
  scope: string;
  hashes: Record<string, string>;
  artifactHashes: Record<string, string>;
  sourceSnapshots: Record<string, string>;
  cases: Array<{ status: string; id: string }>;
  failures: unknown[];
  skips: unknown[];
  changedInputs: unknown[];
};
const [rustPath, devicePath, portPath, tracePath] = process.argv.slice(2);
assert(
  rustPath && devicePath && portPath && tracePath,
  'Pass current Rust, direct device, audio port and real Runtime trace result.json paths',
);
const priorPath =
    'artifacts/r10-architecture/rust-regression/run-Ld7rL4/result.json',
  baselinePath =
    'artifacts/engine-functional/R16/player-audio-port-baseline/run-SoS85t/result.json';
const rust = readJson<Rust>(rustPath),
  prior = readJson<Rust>(priorPath),
  device = readJson<Receipt>(devicePath),
  port = readJson<Receipt>(portPath),
  trace = readJson<Receipt>(tracePath),
  baseline = readJson<Receipt>(baselinePath);
const base = resolve(
  'artifacts/engine-functional/r16-player-audio-port-checks',
);
mkdirSync(base, { recursive: true });
const out = mkdtempSync(join(base, 'run-')),
  files: string[] = [];
const changed = [
  process.argv[1]!,
  'scripts/engine/check-r16-player-device.ts',
  'scripts/engine/check-r16-player-audio-port-baseline.ts',
];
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
function verify(hashes: Record<string, string>) {
  for (const [path, sha] of Object.entries(hashes))
    assert.equal(hashFile(path), sha, path);
  return Object.keys(hashes).length;
}
await runEngineGate(
  'R16',
  'r16-game-ui-audio/1',
  'player-audio-port-checks',
  'BOUNDED_PLAYER_PORT_AND_LOOPBACK_NOT_ORDINARY_HOST_OR_FULL_QUALIFICATION',
  [
    {
      id: 'static-baseline-snapshots-not-executed-device-semantics',
      run() {
        assert.equal(baseline.status, 'FAIL');
        assert.equal(baseline.scope, 'BASELINE');
        assert.equal(baseline.failures.length, 1);
        assert.equal(baseline.cases.length, 1);
        for (const [source, snapshot] of Object.entries(
          baseline.sourceSnapshots,
        )) {
          assert.equal(
            hashFile(join(dirname(baselinePath), snapshot)),
            baseline.hashes[source],
            source,
          );
        }
        return {
          missingEntries: 1,
          executedDeviceSemantics: 'NOT_RUN',
          snapshotCount: Object.keys(baseline.sourceSnapshots).length,
        };
      },
    },
    {
      id: 'full-rust-current-and-all-original-case-identities',
      run() {
        assert.equal(rust.status, 'PASS');
        assert.deepEqual(rust.changedInputs, []);
        const cases = rust.runs.flatMap((r) => r.cases),
          old = prior.runs.flatMap((r) => r.cases);
        assert.equal(old.length, 960);
        assert.equal(cases.length, 966);
        assert.equal(cases.filter((c) => c.status === 'ok').length, 854);
        const id = (c: Case) => c.target + '::' + c.name,
          current = new Map(cases.map((c) => [id(c), c.status]));
        for (const c of old) assert.equal(current.get(id(c)), c.status, id(c));
        const added = cases.filter((c) => !old.some((o) => id(o) === id(c)));
        assert.equal(added.length, 6);
        assert(
          added.every(
            (c) =>
              c.status === 'ok' &&
              c.name.startsWith('audio::port::tests::'),
          ),
        );
        assert.equal(rust.ignored.length, 112);
        assert.equal(
          rust.binaries['target/debug/game-runtime.exe'],
          trace.hashes['target/debug/game-runtime.exe'],
          'Runtime trace producer binary identity',
        );
        assert.equal(trace.status, 'PASS');
        assert.equal(trace.cases.length, 4);
        assert(trace.cases.every((c) => c.status === 'PASS'));
        assert.deepEqual(trace.changedInputs, []);
        assert.deepEqual(trace.failures, []);
        assert.deepEqual(trace.skips, []);
        verify(trace.hashes);
        verify(trace.artifactHashes);
        for (const run of rust.runs) {
          assert.equal(run.exit, 0);
          assert(!run.error);
          assert(
            run.summaries.every((s) => s.failed === 0 && s.filtered === 0),
          );
        }
        const unchanged = Object.fromEntries(
          Object.entries(prior.hashes).filter(
            ([p]) => p.startsWith('crates/player/') && p.endsWith('_tests.rs'),
          ),
        );
        verify(unchanged);
        return {
          total: 966,
          passed: 854,
          originalIgnoredUnaccepted: 112,
          originalPreserved: 960,
          added,
          unchangedPlayerTestFiles: Object.keys(unchanged).length,
          sources: verify(rust.hashes),
          binaries: verify(rust.binaries),
        };
      },
    },
    {
      id: 'actual-endpoint-loopback-current-source-and-artifacts',
      run() {
        assert.equal(device.task, 'player-device');
        assert.equal(port.task, 'player-audio-port');
        for (const receipt of [device, port]) {
          assert.equal(receipt.status, 'PASS');
          assert.equal(receipt.cases.length, 2);
          assert(receipt.cases.every((c) => c.status === 'PASS'));
          assert.deepEqual(receipt.failures, []);
          assert.deepEqual(receipt.skips, []);
          assert.deepEqual(receipt.changedInputs, []);
          verify(receipt.hashes);
          verify(receipt.artifactHashes);
        }
        return {
          sources: verify(device.hashes),
          artifacts: verify(device.artifactHashes),
          portSources: verify(port.hashes),
          portArtifacts: verify(port.artifactHashes),
          normalHost: false,
          distinctDeviceSwitch: 'NOT_RUN',
          queueAndTimeoutPort:
            'IMPLEMENTED_INTERNAL_SEMANTICS_REAL_FIVE_SECOND_TEST',
          frozenQualification: 'NOT_RUN',
        };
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
      id: 'targeted-lint',
      run: () =>
        command('lint', ['node_modules/oxlint/bin/oxlint', ...changed]),
    },
    {
      id: 'actual-source-and-cargo-dependency-guard',
      async run() {
        const result = await command('guard', [
          'scripts/check-r10-architecture-guard.ts',
        ]);
        const output = /PASS P68-01: 4\/4 actual cases; ([^\r\n]+)/u.exec(
          result.stdout,
        )?.[1];
        assert(output, result.stdout);
        const path = join(output, 'result.json');
        const guard = readJson<Receipt>(path);
        assert.equal(guard.status, 'PASS');
        assert.equal(guard.cases.length, 4);
        assert(guard.cases.every((c) => c.status === 'PASS'));
        assert.deepEqual(guard.failures, []);
        assert.deepEqual(guard.skips, []);
        assert.deepEqual(guard.changedInputs, []);
        files.push(path);
        return { path, cases: 4, sources: verify(guard.hashes) };
      },
    },
  ],
  [
    ...changed,
    'scripts/engine/evidence.ts',
    rustPath,
    priorPath,
    devicePath,
    portPath,
    tracePath,
    baselinePath,
    ...Object.values(baseline.sourceSnapshots).map((p) =>
      join(dirname(baselinePath), p),
    ),
    ...nativeRuntimeEvidenceSources(),
    ...Object.keys(device.artifactHashes),
    ...Object.keys(port.artifactHashes),
    ...Object.keys(trace.artifactHashes),
    ...rust.runs.map((r) => r.log),
    ...Object.keys(rust.binaries),
    'docs/design/R16-DELIVERY-CONTRACT.json',
    'tsconfig.json',
    '.oxlintrc.json',
  ],
  () => files,
);
