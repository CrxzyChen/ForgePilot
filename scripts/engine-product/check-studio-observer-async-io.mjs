import assert from 'node:assert/strict';
import { appendFile, writeFile } from 'node:fs/promises';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createObservationWriter } from './studio-observer-async-writer.mjs';
import { asynchronousObservationSource } from './studio-observer-async-io.mjs';
import { runEngineGate } from '../engine/evidence.ts';

const originalPath = resolve('artifacts/engine-product/N08/studio-startup-memory-matrix-pak3_umk/repetition-2/probe.mjs');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-observer-async-check-'));
const helper = resolve('scripts/engine-product/studio-observer-async-writer.mjs');
const artifacts = [];
await runEngineGate('N08', 'engine-product-development/1', 'studio-observer-async-io', 'OBSERVER_IO_CHECK_NOT_WORKLOAD_QUALIFICATION', [
  { id: 'all-assertions-exact-source-reversal-and-parse', run() {
    const result = asynchronousObservationSource(readFileSync(originalPath, 'utf8'), pathToFileURL(helper).href);
    const entry = join(out, 'probe.mjs'), method = join(out, 'method.json');
    writeFileSync(entry, result.source); writeFileSync(method, JSON.stringify(result, null, 2));
    artifacts.push(entry, method);
    const checked = spawnSync(process.execPath, ['--check', entry], { encoding: 'utf8', windowsHide: true });
    assert.equal(checked.status, 0, checked.stderr);
    return { originalAssertions: result.originalAssertions, awaitedWriteCalls: result.writeCalls };
  } },
  { id: 'exact-json-png-bytes-and-sequential-trace', async run() {
    const writer = createObservationWriter(out), row = { title: '原记录', frames: [{ tick: 300 }], value: null };
    await writer.json('parity', row);
    const png = readFileSync(resolve('artifacts/engine-product/N08/studio-startup-memory-matrix-pak3_umk/repetition-1/capture-pair-1-cdp.png'));
    await writer.blob(join(out, 'parity.png'), png);
    assert.equal(readFileSync(join(out, 'parity.json'), 'utf8'), JSON.stringify(row, null, 2));
    assert.deepEqual(readFileSync(join(out, 'parity.png')), png);
    const rows = readFileSync(join(out, 'observer-io.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
    assert.deepEqual(rows.map(r => r.sequence), [0, 1]); assert(rows.every(r => r.status === 'WRITTEN'));
    assert(rows[1].startedAt >= rows[0].completedAt);
    artifacts.push(...['parity.json', 'parity.png', 'observer-io.jsonl'].map(n => join(out, n)));
    return { records: rows.length, exactBytes: true };
  } },
  { id: 'blocked-write-yields-and-rejects-overlap-without-queue', async run() {
    let release, entered;
    const blocked = new Promise(r => { release = r; });
    const started = new Promise(r => { entered = r; });
    const trace = [];
    const writer = createObservationWriter(out, {
      async writeFile() { entered(); await blocked; }, async appendFile(_path, value) { trace.push(JSON.parse(value)); },
    });
    const writing = writer.json('controlled', { controlled: true }); await started;
    await assert.rejects(writer.json('overlap', {}), /OBSERVER_CONCURRENT_WRITE/u);
    let timerFired = false; await new Promise(r => setTimeout(() => { timerFired = true; r(); }, 20));
    assert(timerFired); assert.equal(trace.length, 0); release(); await writing;
    assert.equal(trace.length, 1); assert.equal(trace[0].status, 'WRITTEN');
    return { timerWhileWritePending: true, overlapRejected: true, controlledDelayOnly: true };
  } },
  { id: 'write-and-trace-failures-propagate', async run() {
    const failure = Error('CONTROLLED_WRITE_FAILURE'); let trace;
    const writer = createObservationWriter(out, { async writeFile() { throw failure; }, async appendFile(_p, value) { trace = JSON.parse(value); } });
    await assert.rejects(writer.json('bad', {}), e => e === failure); assert.equal(trace.status, 'FAIL');
    await assert.rejects(createObservationWriter(out, { writeFile, async appendFile() { throw Error('CONTROLLED_TRACE_FAILURE'); } }).json('trace-failure', {}), /CONTROLLED_TRACE_FAILURE/u);
    const actual = createObservationWriter(out, { writeFile, appendFile });
    await assert.rejects(actual.blob(join(out, 'missing-directory', 'x'), 'x'), e => e.code === 'ENOENT');
    artifacts.push(join(out, 'trace-failure.json'));
    return { writeFailurePreserved: true, traceFailureRejected: true, realIoFailureRejected: true };
  } },
], [process.argv[1], helper, 'scripts/engine-product/studio-observer-async-io.mjs', originalPath,
  'docs/development/contracts/N08-STUDIO-OBSERVER-ASYNC-IO.md',
  'artifacts/engine-product/N08/studio-startup-memory-matrix-pak3_umk/repetition-1/capture-pair-1-cdp.png'], () => artifacts);
