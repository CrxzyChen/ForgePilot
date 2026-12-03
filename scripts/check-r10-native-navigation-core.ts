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

const base = resolve('artifacts/r10-native-navigation-core-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
function tree(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? tree(path) : [path];
  });
}
const files = [
  'Cargo.toml',
  'Cargo.lock',
  'scripts/check-r10-native-navigation-core.ts',
  'docs/testing/R10-NATIVE-NAVIGATION-CORE-v1.json',
  'docs/testing/R10-NATIVE-NAVIGATION-FOLLOW-v1.json',
  'docs/testing/R10-NATIVE-NAVIGATION-OBSTACLES-v1.json',
  'docs/testing/R10-NATIVE-NAVIGATION-SAVE-v1.json',
  'docs/testing/R10-NAVIGATION-DETOUR-PROBE-v1.json',
  'docs/testing/R10-NAVIGATION-BACKEND-PROBE-v1.json',
  'tools/navigation-backend-probe/detour/Cargo.toml',
  'tools/navigation-backend-probe/detour/Cargo.lock',
  'tools/navigation-backend-probe/detour/src/main.rs',
  'tools/navigation-backend-probe/src/main.rs',
  ...tree('crates/navigation'),
  ...tree('crates/physics'),
  ...tree('third-party/recastnavigation-rs'),
].sort();
const sha = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const fingerprint = () =>
  Object.fromEntries(files.map((path) => [path, sha(path)]));
const hashes = fingerprint();
const commands: unknown[] = [];
function run(
  name: string,
  command: string,
  args: string[],
  restricted = false,
  input?: string,
) {
  const result = spawnSync(command, args, {
    encoding: 'utf8',
    timeout: 240_000,
    windowsHide: true,
    input,
    env: restricted
      ? {
          ...process.env,
          PATH: join(process.env.SystemRoot ?? 'C:/Windows', 'System32'),
        }
      : process.env,
  });
  writeFileSync(join(output, `${name}.stdout`), result.stdout ?? '');
  writeFileSync(join(output, `${name}.stderr`), result.stderr ?? '');
  commands.push({
    name,
    command,
    args,
    pid: result.pid,
    inputSha256:
      input === undefined
        ? null
        : createHash('sha256').update(input).digest('hex'),
    exitCode: result.status,
    error: result.error?.message ?? null,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout;
}
let failure: string | null = null;
let binary: { path: string; sha256: string } | null = null;
const trials: unknown[] = [];
const persistenceTrials: unknown[] = [];
let persistenceBinary: { path: string; sha256: string } | null = null;
try {
  const tests = run('core-tests', 'cargo', [
    'test',
    '--locked',
    '-p',
    'ai-game-navigation',
    '--lib',
  ]);
  assert.match(
    tests,
    /23 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out/,
  );
  run('detour-build', 'cargo', [
    'build',
    '--release',
    '--locked',
    '--manifest-path',
    'tools/navigation-backend-probe/detour/Cargo.toml',
  ]);
  const path = resolve(
    'tools/navigation-backend-probe/detour/target/release/r10-navigation-detour-probe.exe',
  );
  binary = { path, sha256: sha(path) };
  for (let index = 0; index < 3; index++) {
    const result = JSON.parse(run(`detour-${index}`, path, [], true));
    assert.equal(result.status, 'PASS');
    assert.deepEqual(
      result.results.map((item: { case: string }) => item.case),
      ['open', 'hole', 'barrier', 'ramp'],
    );
    if (index) assert.deepEqual(result, trials[0], 'Fresh processes differ');
    trials.push(result);
  }
  assert.equal(sha(path), binary.sha256);
  run('save-build', 'cargo', [
    'build',
    '--locked',
    '-p',
    'ai-game-navigation',
    '--example',
    'save_probe',
  ]);
  const savePath = resolve('target/debug/examples/save_probe.exe');
  persistenceBinary = { path: savePath, sha256: sha(savePath) };
  const original = JSON.parse(run('save-original', savePath, [], true));
  writeFileSync(join(output, 'navigation-save.json'), original.saved);
  for (let index = 0; index < 3; index++) {
    const continued = JSON.parse(
      run(
        `save-restored-${index}`,
        savePath,
        ['continue'],
        true,
        original.saved,
      ),
    );
    assert.deepEqual(
      continued,
      original.trace,
      'Fresh-process navigation continuation differs',
    );
    persistenceTrials.push(continued);
  }
  assert.equal(sha(savePath), persistenceBinary.sha256);
  assert.deepEqual(fingerprint(), hashes, 'Inputs changed during execution');
} catch (error) {
  failure = String(error);
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      scope:
        'Native navigation core, physical following, obstacle replanning and source-bound navigation persistence; fresh-process navigation continuation plus backend probes; no production SDK/mailbox, physics disk save, Studio/Player or performance acceptance',
      hashes,
      commands,
      binary,
      trials,
      persistenceBinary,
      persistenceTrials,
      failure,
      logs: Object.fromEntries(
        readdirSync(output).map((name) => [name, sha(join(output, name))]),
      ),
    },
    null,
    2,
  ),
);
console.log(`${failure ? 'FAIL' : 'PASS'} native navigation core ${output}`);
if (failure) throw new Error(failure);
