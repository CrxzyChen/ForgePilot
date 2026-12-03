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

const base = resolve('artifacts/r10-native-navigation-sdk-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
function tree(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((e) => {
    const path = join(directory, e.name);
    return e.isDirectory() ? tree(path) : [path];
  });
}
const files = [
  'Cargo.toml',
  'Cargo.lock',
  'docs/testing/R10-NATIVE-NAVIGATION-SDK-v1.json',
  'docs/testing/R10-NAVIGATION-OBSTACLE-SDK-v1.json',
  'scripts/check-r10-native-navigation-sdk.ts',
  ...tree('crates/navigation'),
  ...tree('crates/physics'),
  ...tree('crates/engine-runtime'),
  ...tree('third-party/recastnavigation-rs'),
].sort();
const sha = (path: string) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const fingerprint = () =>
  Object.fromEntries(files.map((path) => [path, sha(path)]));
const hashes = fingerprint();
const commands: unknown[] = [];
const run = (name: string, args: string[]) => {
  const result = spawnSync('cargo', args, {
    encoding: 'utf8',
    timeout: 240_000,
    windowsHide: true,
  });
  writeFileSync(join(output, `${name}.stdout`), result.stdout ?? '');
  writeFileSync(join(output, `${name}.stderr`), result.stderr ?? '');
  commands.push({
    name,
    args,
    pid: result.pid,
    status: result.status,
    error: result.error?.message ?? null,
  });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  return result.stdout;
};
let failure: string | null = null;
let historicalIgnored: string[] = [];
try {
  const sdk = run('navigation-sdk', [
    'test',
    '--locked',
    '-p',
    'ai-game-runtime',
    '--lib',
    'navigation_sdk',
  ]);
  assert.match(sdk, /10 passed; 0 failed; 0 ignored/);
  const core = run('navigation-core', [
    'test',
    '--locked',
    '-p',
    'ai-game-navigation',
    '--lib',
  ]);
  assert.match(
    core,
    /23 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out/,
  );
  const host = run('host-regression', [
    'test',
    '--locked',
    '-p',
    'ai-game-runtime',
    '--lib',
  ]);
  assert.match(
    host,
    /251 passed; 0 failed; 6 ignored; 0 measured; 0 filtered out/,
  );
  historicalIgnored = host
    .split(/\r?\n/u)
    .filter((line) => /\.\.\. ignored,/u.test(line));
  assert.equal(historicalIgnored.length, 6);
  assert.ok(
    historicalIgnored.every((line) =>
      /requires (root motion consumption|root crossfade|machine root consumption|machine root rebase|layer root|layer root rebase) fixture/u.test(
        line,
      ),
    ),
  );
  const adapter = run('process-adapter', [
    'test',
    '--locked',
    '-p',
    'ai-game-runtime',
    '--bin',
    'game-runtime',
  ]);
  assert.match(
    adapter,
    /[1-9]\d* passed; 0 failed; 0 ignored; 0 measured; 0 filtered out/,
  );
  assert.deepEqual(fingerprint(), hashes, 'Source changed during run');
} catch (error) {
  failure = String(error);
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      commands,
      failure,
      historicalIgnored,
      scope:
        'Compiled program and real QuickJS/native-physics navigation SDK correctness. Six pre-existing external animation fixtures remain ignored in broad regression; includes bounded dynamic obstacle SDK; no ordinary project compiler, Player journey, full persistence or performance qualification.',
      logs: Object.fromEntries(
        readdirSync(output).map((name) => [name, sha(join(output, name))]),
      ),
    },
    null,
    2,
  ),
);
console.log(`${failure ? 'FAIL' : 'PASS'} navigation SDK ${output}`);
if (failure) throw new Error(failure);
