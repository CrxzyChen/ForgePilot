import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust = verifiedRustRegression();
mkdirSync('artifacts/engine-product/N05', { recursive: true });
const out = mkdtempSync(resolve('artifacts/engine-product/N05/gpu-retirement-'));
const names = [
  'static_resource_tests::device_recovery_recreates_gpu_and_rejects_old_generation',
  'device_recovery::tests::device_recovery_close_prunes_pending_creation',
  'renderer_gpu_diagnostics::tests::actual_gpu_readback_unsupported_cancellation_and_device_loss',
  'sprite_resource_budget_tests::sprite_explicit_retirement_is_immediate_idempotent_and_rebuildable',
  'sprite_resource_budget_tests::sprite_scene_boundary_retires_before_next_frame_and_preserves_live_slots',
];
const hashes = { ...rust.hashes, ...rust.binaries, ...Object.fromEntries([import.meta.filename, rust.report, 'docs/development/contracts/N05-GPU-WINDOW-LIFECYCLE.md'].map(p => [p, hashFile(p)])) };
const cases: Array<{ id: string; status: string; log: string; error?: string }> = [];
for (const [index, name] of names.entries()) {
  console.log('N05 explicit GPU', name);
  const log = join(out, index + '.json');
  try {
    const original = rust.runs[1].cases.filter((c: { name: string }) => c.name === name);
    assert.equal(original.length, 1); assert(original[0].status.startsWith('ignored'));
    const args = ['test', '--locked', '-p', 'ai-game-player', '--bin', 'ai-game-player', name, '--', '--ignored', '--exact', '--nocapture', '--test-threads=1'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 300000, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, AIGAME_STATIC_RESOURCE_ARTIFACTS: out, AIGAME_SPRITE_BUDGET_ARTIFACTS: out } });
    writeFileSync(log, JSON.stringify({ command: ['cargo', ...args], exit: child.status, error: child.error?.message, stdout: child.stdout, stderr: child.stderr }, null, 2));
    assert(!child.error, child.error?.message); assert.equal(child.status, 0, child.stdout + child.stderr);
    assert(child.stdout.includes('test ' + name + ' ... ok')); assert.match(child.stdout, /1 passed; 0 failed; 0 ignored;/u);
    cases.push({ id: name, status: 'PASS', log });
  } catch (e) { cases.push({ id: name, status: 'FAIL', log, error: e instanceof Error ? e.stack : String(e) }); }
  writeFileSync(join(out, 'progress.json'), JSON.stringify(cases, null, 2));
}
let details: unknown, detailFailure: string | undefined;
try {
  const device = JSON.parse(readFileSync(join(out, 'device-recovery/result.json'), 'utf8'));
  assert.equal(device.correctness, 'PASS'); assert.deepEqual(device.generations.map((r: { generation: number }) => r.generation), [1, 2, 3, 4]);
  for (const r of device.generations) { assert.equal(r.reads, 1); assert.equal(r.decodes, 1); assert.equal(r.uploads, 1); }
  const pool = JSON.parse(readFileSync(join(out, 'recovery-close.json'), 'utf8')); assert.equal(pool.active, 0); assert.equal(pool.queued, 0);
  details = { device, pool };
} catch (e) { detailFailure = String(e); }
const changedInputs = Object.entries(hashes).filter(([p, h]) => hashFile(p) !== h);
const failures = cases.filter(c => c.status === 'FAIL');
const artifacts = readdirSync(out, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
const status = !failures.length && !detailFailure && !changedInputs.length ? 'PASS' : 'FAIL';
writeFileSync(join(out, 'result.json'), JSON.stringify({ identity: 'engine-gpu-retirement/1', task: 'N05-02', status, cases, details, detailFailure, failures, skips: [], changedInputs, hashes, artifactHashes: Object.fromEntries(artifacts.map(p => [p, hashFile(p)])), rust: rust.report, originalIgnored: rust.ignored.length, explicitlyExecuted: names, performanceQualification: 'NOT_RUN' }, null, 2));
console.log(JSON.stringify({ out, status, cases }));
if (status !== 'PASS') process.exitCode = 1;
