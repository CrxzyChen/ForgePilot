import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { walk } from '../r10/architecture-inventory.ts';

mkdirSync('artifacts/engine-product/N05', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N05/current-ui-runtime-'));
const inputs = [...walk('crates/ui'), ...walk('crates/ui-host'), ...walk('crates/servers/text'), ...walk('crates/engine-core'), 'third-party/ai-game-sans-sc/AIGameSansSC.ttf', 'third-party/noto-sans-sc/NotoSansSC.ttf', 'Cargo.toml', 'Cargo.lock', 'rust-toolchain.toml', '.cargo/config.toml', import.meta.filename];
const hashes = Object.fromEntries(inputs.map(p => [p, hashFile(p)]));
const files: string[] = [];
function run(name: string, args: string[]) {
  const result = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 16 * 1024 * 1024 });
  const path = join(out, name + '.json'); writeFileSync(path, JSON.stringify({ command: ['cargo', ...args], exit: result.status, error: result.error?.message, stdout: result.stdout, stderr: result.stderr }, null, 2)); files.push(path);
  assert(!result.error, result.error?.message); assert.equal(result.status, 0, result.stdout + result.stderr); return result;
}
const cases: Array<{ id: string; status: string; details?: unknown; error?: string }> = [];
try {
  const tested = run('tests', ['test', '--locked', '-p', 'ai-game-ui', '-p', 'ai-game-ui-host', '--', '--nocapture']);
  const tests = [...tested.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1]!, status: m[2]! }));
  assert(tests.length >= 6); assert(tests.every(t => t.status === 'ok'));
  assert(!tested.stdout.includes('FAILED')); assert(!tested.stdout.includes(' ... ignored'));
  const units = ['crates/ui-host/src/bin/ui_runtime_v2/tests.rs', 'crates/ui-host/src/bin/ui_runtime_v2/protocol.rs'].map(p => readFileSync(p, 'utf8')).join('\n');
  const sessionIds = [...units.matchAll(/#\[test\]\s*fn (\w+)/gu)].map(m => m[1]!);
  assert(sessionIds.length >= 6);
  for (const id of sessionIds) assert.equal(tests.filter(t => t.id.endsWith('::' + id)).length, 1, id);
  run('build', ['build', '--locked', '-p', 'ai-game-ui-host', '--bins']);
  const binary = resolve('target/debug/ui-runtime-v2.exe');
  cases.push({ id: 'actual-current-ui-library-session-tests-and-build', status: 'PASS', details: { processBinary: { path: binary, sha256: hashFile(binary) }, tests, sessionIds } });
} catch (e) { cases.push({ id: 'actual-current-ui-library-session-tests-and-build', status: 'FAIL', error: e instanceof Error ? e.stack : String(e) }); }
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h), failures = cases.filter(c => c.status !== 'PASS');
const status = failures.length || changedInputs.length ? 'FAIL' : 'PASS';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-current-ui-runtime-build/1', status, cases, failures, skips: [], changedInputs, hashes, artifactHashes: Object.fromEntries(files.map(p => [p, hashFile(p)])), scope: 'Actual current UI crate tests and Debug layout-process build. Does not claim the historical ui-session-v2 unavailable-capability assertion passes, ordinary window delivery or physical DPI qualification.' }, null, 2));
console.log(JSON.stringify({ out, status, cases })); if (status !== 'PASS') process.exitCode = 1;
