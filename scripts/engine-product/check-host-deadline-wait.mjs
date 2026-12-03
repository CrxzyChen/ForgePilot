/** Verify the native wait adapter with actual binary/protocol cases and unchanged safety assertions. */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { rustInputs } from '../r10/architecture-rust-regression.ts';
import { hashFile } from '../engine/evidence.ts';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/host-deadline-wait-'));
const sources = [...rustInputs(), import.meta.filename, 'docs/development/contracts/N08-HOST-DEADLINE-WAIT.json',
  'scripts/engine-product/check-host-schedule.ts', 'scripts/engine-product/check-host-protocol.ts', 'studio/runtime-host/native-host-scheduler.ts'];
const hashes = Object.fromEntries(sources.map(p => [p, hashFile(p)]));
const runs = [];
for (const args of [
  ['test', '--locked', '-p', 'ai-game-runtime', '--bin', 'game-runtime', '--', '--test-threads=1'],
  ['test', '--locked', '-p', 'ai-game-runtime', '--lib', 'host_schedule::', '--', '--test-threads=1'],
  ['build', '--locked', '-p', 'ai-game-runtime', '--bin', 'game-runtime'],
]) {
  const c = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 900000, maxBuffer: 32 * 1024 * 1024 });
  const output = c.stdout + '\n' + c.stderr, log = join(out, `cargo-${runs.length}.log`); writeFileSync(log, output);
  const cases = [...output.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
  const coverage = args[0] !== 'test' || (cases.length >= 3 && cases.every(r => r.status === 'ok') && /test result: ok\. \d+ passed; 0 failed; 0 ignored;/.test(output));
  const required = args.includes('--bin') && args[0] === 'test' ? [
    'queued_command_avoids_sleep', 'command_during_wait_precedes_timeout', 'disconnect_avoids_sleep',
    'empty_wake_rechecks_core_and_caps_sleep', 'disconnect_during_wait_retires',
  ] : [];
  const status = c.status === 0 && !c.error && coverage && required.every(name => cases.some(r => r.id.endsWith('::' + name))) ? 'PASS' : 'FAIL';
  runs.push({ command: ['cargo', ...args], exit: c.status, error: c.error?.message, status, cases, log, logHash: hashFile(log) });
  console.log(JSON.stringify({ out, stage: args.slice(0, 7), status, cases: cases.length }));
  if (status !== 'PASS') break;
}
if (runs.length === 3 && runs.every(r => r.status === 'PASS')) {
  const isolated = join(out, 'original-checks'); mkdirSync(isolated); symlinkSync(resolve('target'), join(isolated, 'target'), 'junction');
  for (const [script, expected] of [['check-host-schedule.ts', 6], ['check-host-protocol.ts', 7]]) {
    const c = spawnSync(process.execPath, [resolve('scripts/engine-product', script)], { cwd: isolated, encoding: 'utf8', windowsHide: true, timeout: 60000 });
    const log = join(out, script + '.log'); writeFileSync(log, c.stdout + '\n' + c.stderr);
    const base = join(isolated, 'artifacts/engine-product/N01');
    let receipt;
    if (c.status === 0) receipt = script.includes('schedule') ? join(base, 'native-host-port.json') : join(base, readdirSync(base).find(n => n.startsWith('protocol-')), 'result.json');
    const r = receipt ? JSON.parse(readFileSync(receipt, 'utf8')) : null;
    const status = c.status === 0 && !c.error && r?.status === 'PASS' && r.checks.length === expected && r.failures.length === 0 && (!r.skips || r.skips.length === 0) ? 'PASS' : 'FAIL';
    runs.push({ command: ['node', script], exit: c.status, error: c.error?.message, status, expected, receipt, receiptHash: receipt ? hashFile(receipt) : null, checks: r?.checks, log, logHash: hashFile(log) });
    console.log(JSON.stringify({ out, stage: script, status, checks: r?.checks.length }));
    if (status !== 'PASS') break;
  }
}
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h);
const status = runs.length === 5 && runs.every(r => r.status === 'PASS') && !changedInputs.length ? 'PASS' : 'FAIL';
const binary = resolve('target/debug/game-runtime.exe');
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'n08-host-deadline-wait/1', status, runs, hashes, changedInputs,
  binaries: status === 'PASS' ? { [binary]: hashFile(binary) } : {}, qualification: 'NOT_RUN',
  scope: 'Actual Rust binary wait-boundary cases, pure scheduler tests, and original adapter/protocol checks in isolated output directory. No altered assertions or performance acceptance.' }, null, 2));
assert.equal(status, 'PASS');
