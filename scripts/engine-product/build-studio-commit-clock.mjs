/** Targeted native session verification and current Release process build. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { rustInputs } from '../r10/architecture-rust-regression.ts';
import { hashFile } from '../engine/evidence.ts';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-commit-clock-build-'));
const hashes = Object.fromEntries([...rustInputs(), import.meta.filename, 'docs/development/contracts/N08-STUDIO-COMMIT-CLOCK.json',
  'studio/runtime-host/native-commit-ledger.ts', 'studio/runtime-host/native-commit-clock.ts',
  'studio/contracts/native-commit-ledger.ts', 'studio/contracts/session-data.ts'].map(p => [p, hashFile(p)]));
const commands = [
  ['test', '--locked', '-p', 'ai-game-runtime', '--lib', 'native_session::', '--', '--test-threads=1'],
  ['build', '--locked', '--release', '-p', 'ai-game-runtime', '--bin', 'game-runtime'],
  ['build', '--locked', '--release', '-p', 'ai-game-ui', '--bin', 'ui-runtime-v2'],
];
const runs = [];
for (const [i, args] of commands.entries()) {
  const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 900000, maxBuffer: 16 * 1024 * 1024 });
  const output = child.stdout + '\n' + child.stderr, log = join(out, `cargo-${i}.log`);
  writeFileSync(log, output);
  const cases = [...output.matchAll(/^test (native_session::\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
  const required = ['native_session_timing_is_optional_bounded_and_non_authoritative', 'native_session_retry_is_shared_and_conflicts_do_not_mutate',
    'completion_clock_preserves_equal_samples_and_rejects_corruption_stickily'];
  const coverage = i !== 0 || (cases.length > 10 && cases.every(c => c.status === 'ok') &&
    required.every(name => cases.some(c => c.id.endsWith('::' + name))) && /test result: ok\. \d+ passed; 0 failed; 0 ignored;/.test(output));
  const status = child.status === 0 && !child.error && coverage ? 'PASS' : 'FAIL';
  runs.push({ command: ['cargo', ...args], exit: child.status, error: child.error?.message, status, log, logHash: hashFile(log), cases });
  console.log(JSON.stringify({ out, stage: args[0], status, cases: cases.length }));
  if (status !== 'PASS') break;
}
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h);
const binaries = ['game-runtime', 'ui-runtime-v2'].map(name => resolve('target/release/' + name + '.exe'));
const status = runs.length === 3 && runs.every(r => r.status === 'PASS') && !changedInputs.length ? 'PASS' : 'FAIL';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'n08-studio-commit-clock-build/1', status, runs, changedInputs, hashes,
  binaries: status === 'PASS' ? Object.fromEntries(binaries.map(p => [p, hashFile(p)])) : {}, scope: 'NativeSession tests and Release game-runtime/UI2 process builds; full Rust gate NOT_RUN. No installation/publication.' }, null, 2));
assert.equal(status, 'PASS');
