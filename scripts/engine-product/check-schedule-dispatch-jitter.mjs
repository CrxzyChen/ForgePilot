import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeHostScheduler } from '../../studio/runtime-host/native-host-scheduler.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';

const buildPath = resolve(process.argv[2]), build = JSON.parse(readFileSync(buildPath, 'utf8'));
assert.equal(build.identity, 'n08-studio-commit-clock-build/1'); assert.equal(build.status, 'PASS'); assert.deepEqual(build.changedInputs, []);
for (const [p, h] of Object.entries({ ...build.hashes, ...build.binaries })) assert.equal(hashFile(p), h, p);
const binary = Object.keys(build.binaries).find(p => p.endsWith('game-runtime.exe')); assert(binary);
const out = mkdtempSync(resolve('artifacts/engine-product/N08/schedule-dispatch-jitter-')), raw = join(out, 'raw.json');
const p95 = values => [...values].sort((a, b) => a - b)[Math.ceil(values.length * .95) - 1];
await runEngineGate('N08', 'engine-product-development/1', 'schedule-dispatch-jitter', 'CONTROLLED_NATIVE_PERMIT_ARRIVAL_DIAGNOSTIC_NOT_GAME_QUALIFICATION', [{ id: 'actual-native-clock-port-with-immediate-controlled-completion', async run() {
  const rows = [], errors = []; let done, timer, identity;
  const complete = new Promise(resolve => { done = resolve; });
  const scheduler = new NativeHostScheduler(binary, async () => {
    if (rows.length >= 720) throw Error('DISPATCH_OVERFLOW');
    rows.push({ ordinal: rows.length + 1, arrivalNs: process.hrtime.bigint().toString() });
    if (rows.length === 720) { scheduler.stop(); done(); }
    return true;
  }, error => { errors.push(String(error)); done(); }, debtNs => { errors.push('OVERLOAD:' + debtNs); done(); });
  let result;
  try {
    await scheduler.start(); const pid = scheduler.residency.pid; assert(pid);
    identity = JSON.parse((await promisify(execFile)('python', ['-c', 'import sys,json,psutil;p=psutil.Process(int(sys.argv[1]));print(json.dumps(dict(pid=p.pid,birth=p.create_time(),executable=p.exe(),args=p.cmdline())))', String(pid)], { encoding: 'utf8', windowsHide: true, timeout: 15000 })).stdout);
    assert.equal(resolve(identity.executable).toLowerCase(), binary.toLowerCase()); assert(identity.args.includes('--host-schedule'));
    await Promise.race([complete, new Promise((_, reject) => { timer = setTimeout(() => reject(Error('DISPATCH_TIMEOUT')), 45000); })]);
    const deadline = performance.now() + 2500;
    while (scheduler.residency.outstandingRequests || scheduler.residency.pendingCallbacks) { assert(performance.now() < deadline, 'DISPATCH_RETIRE_PENDING'); await new Promise(resolve => setTimeout(resolve, 5)); }
    assert.deepEqual(errors, []); assert.equal(rows.length, 720);
    const elapsed = BigInt(rows[719].arrivalNs) - BigInt(rows[119].arrivalNs); assert(elapsed > BigInt(0));
    const gaps = rows.slice(120).map((row, i) => Number(BigInt(row.arrivalNs) - BigInt(rows[i + 119].arrivalNs)) / 1e6);
    assert(gaps.every(n => Number.isFinite(n) && n >= 0));
    result = { status: 'MEASURED', qualification: 'NOT_RUN', callbacks: 720, fixedWindow: [120, 720], intervals: 600,
      permitsPerSecond: 600e9 / Number(elapsed), gapP95Ms: p95(gaps), gapMaxMs: Math.max(...gaps),
      over25ms: gaps.filter(n => n > 25).length, scope: 'Callback arrival through real native host schedule port and unchanged adapter; controlled immediate completion, no game world or presentation.' };
  } finally {
    clearTimeout(timer); await scheduler.close();
    const retired = identity ? JSON.parse(execFileSync('python', ['-c', 'import json,sys,psutil;r=json.loads(sys.argv[1]);alive=False\ntry:\n p=psutil.Process(r["pid"]);alive=p.create_time()==r["birth"] and p.is_running()\nexcept psutil.NoSuchProcess:pass\nprint(json.dumps(dict(alive=alive)))', JSON.stringify(identity)], { encoding: 'utf8', windowsHide: true, timeout: 15000 })) : null;
    writeFileSync(raw, JSON.stringify({ identity, rows, errors, result, retired, residency: scheduler.residency }, null, 2));
    assert(retired && !retired.alive); assert.equal(scheduler.residency.childProcesses, 0);
  }
  return { ...result, raw };
} }], [process.argv[1], buildPath, 'docs/development/contracts/N08-SCHEDULE-DISPATCH-JITTER.json', 'docs/development/contracts/N08-SCHEDULE-DISPATCH-ASYNC-OBSERVER.json', 'studio/runtime-host/native-host-scheduler.ts',
  ...Object.keys(build.hashes), ...Object.keys(build.binaries)], () => [raw]);
