import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { NativeHostScheduler } from '../../studio/runtime-host/native-host-scheduler.ts';
import { observeRuntimeLines, startStudioTransportAttribution } from './studio-transport-attribution.mjs';
import { runEngineGate } from '../engine/evidence.ts';

const executable = resolve(process.argv[2]), out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-transport-preflight-'));
await runEngineGate('N08', 'engine-product-development/1', 'studio-transport-attribution', 'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY', [
  { id: 'fragmented-runtime-lines-counted-without-retaining-payload', run() {
    const rows = [], observe = observeRuntimeLines(r => rows.push(r));
    observe(Buffer.from('{"x":')); observe(Buffer.from('1}\n{"y":2}\n')); observe(Buffer.from('{')); observe(Buffer.from('}\n'));
    assert.deepEqual(rows, [{ bytes: 8, chunks: 2 }, { bytes: 8, chunks: 1 }, { bytes: 3, chunks: 2 }]);
    return { frames: rows.length, bytes: rows.reduce((n, r) => n+r.bytes, 0) };
  } },
  { id: 'actual-native-permit-complete-overload-and-normal-retirement', async run() {
    const observer = startStudioTransportAttribution(executable, join(out, 'transport.json'));
    let resolveOverload, rejectFailure, calls = 0, deadline;
    const overload = new Promise((yes, no) => { resolveOverload = yes; rejectFailure = no; deadline = setTimeout(() => no(Error('PREFLIGHT_OVERLOAD_TIMEOUT')), 5000); });
    const scheduler = new NativeHostScheduler(executable, async () => { calls++; await delay(180); return true; }, rejectFailure, resolveOverload);
    let debt, report;
    try { await scheduler.start(); debt = await overload; }
    finally { clearTimeout(deadline); await scheduler.close(); report = await observer.stop(); }
    assert.equal(calls, 1); assert(debt > 100000000); assert.equal(report.status, 'COLLECTED_DIAGNOSTIC'); assert.deepEqual(report.errors, []);
    assert.equal(report.children.length, 1); const child = report.children[0]; assert.equal(child.mode, 'scheduler'); assert(child.closed);
    assert(child.longest.permitToCompleteWrite.some(r => r.durationMs >= 170 && r.executed));
    assert(child.longest.scheduleAck.some(r => r.op === 'resume')); assert(child.recent.some(r => r.kind === 'schedule-reply' && r.value.status === 'overloaded' && r.value.debtNs === debt));
    await assert.rejects(observer.stop(), /TRANSPORT_OBSERVER_ALREADY_STOPPED/u);
    return { output: out, calls, debtNs: debt, permitToComplete: child.longest.permitToCompleteWrite, qualification: 'NOT_RUN' };
  } },
], [process.argv[1], executable, 'studio/runtime-host/native-host-scheduler.ts', 'scripts/engine-product/studio-transport-attribution.mjs',
  'docs/development/contracts/N08-STUDIO-TRANSPORT-ATTRIBUTION.md'], () => [join(out, 'transport.json')]);
