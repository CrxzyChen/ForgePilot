import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { hashFile, runEngineGate } from './evidence.ts';

const originalPath = 'artifacts/engine-functional/r16-current-anonymous-allocation/measured-driver-before-count-fix.ts';
const currentPath = 'scripts/engine/check-r16-current-anonymous-allocation.ts';
const receiptPath = 'artifacts/engine-functional/R16/current-anonymous-allocation/run-Wecl89/result.json';
const original = readFileSync(originalPath, 'utf8'), current = readFileSync(currentPath, 'utf8');
const gate = JSON.parse(readFileSync(receiptPath, 'utf8'));
const boundHash = Object.entries(gate.hashes).find(([path]) => path.replaceAll('\\', '/').endsWith(currentPath))?.[1];
assert.equal(hashFile(originalPath), boundHash);
const expected = original.replaceAll('\r\n', '\n')
  .replace("  if(index>=512){rows.push({...row,status:'SCRIPT_COUNT_BOUND'});continue;}\n", "  if(index>=512){rows.push({...row,status:'SCRIPT_COUNT_BOUND'});continue;}\n  const sourceIndex=index++;\n")
  .replace("role+'-script-'+index+'.js'", "role+'-script-'+sourceIndex+'.js'")
  .replace("error:String(error)})}index++;", "error:String(error)})}");
assert.equal(current.replaceAll('\r\n', '\n'), expected.replaceAll('\r\n', '\n'));

async function exercise(driver: string, kind: 'large' | 'errors' | 'small') {
  const start = driver.indexOf('async function captureSources('), end = driver.indexOf('\nconst samplingStarted=', start);
  assert(start >= 0 && end > start);
  type Report = { requested: number; rows: Array<{ status: string }> };
  let report: Report | undefined; let calls = 0, writtenBytes = 0;
  const files = new Set<string>();
  const capture = runInNewContext('(' + driver.slice(start, end).trim() + ')', {
    assert, Buffer, createHash, out: 'memory-only',
    writeFileSync(path: string, source: string) { assert(!files.has(path)); files.add(path); writtenBytes += Buffer.byteLength(source); },
    write(_name: string, value: Report) { report = value; },
  });
  // One shared 1MiB string; no Electron, disk payloads, measured workload or GC.
  const source = kind === 'large' ? 'x'.repeat(1048576) : 'const x=1;';
  const children = Array.from({ length: 513 }, (_, i) => ({ callFrame: { scriptId: String(i + 1) }, children: [] }));
  await capture('renderer', { head: { callFrame: { scriptId: '0' }, children } }, async (method: string) => {
    assert.equal(method, 'Debugger.getScriptSource'); calls++;
    if (kind === 'errors') throw Error('Fixture source unavailable');
    return { scriptSource: source };
  }, new Map());
  assert(report);
  assert.equal(report.rows.length, 513); assert.equal(report.requested, 513);
  const rows = report.rows;
  const statuses = Object.fromEntries(['CAPTURED', 'UNAVAILABLE', 'TOTAL_BYTE_BOUND', 'SCRIPT_COUNT_BOUND'].map(status => [status, rows.filter(r => r.status === status).length]));
  assert(writtenBytes <= 67108864);
  return { calls, writtenBytes, statuses };
}

await runEngineGate('R16', 'r16-source-capture-bound/1', 'source-capture-bound', 'TOOLING_BOUND_ONLY_NOT_ENGINE_ACCEPTANCE', [
  { id: 'preserved-measured-driver-reproduces-count-bound-failure', async run() {
    const result = await exercise(original, 'large');
    assert.equal(result.calls, 513); assert.equal(result.statuses.SCRIPT_COUNT_BOUND, 0);
    assert.equal(result.statuses.CAPTURED, 64); assert.equal(result.statuses.TOTAL_BYTE_BOUND, 449);
    return { ...result, countBudgetStatus: 'FAIL', allowedCalls: 512, expectedBaselineFailure: true };
  } },
  { id: 'current-count-bound-includes-byte-rejected-requests', async run() {
    const result = await exercise(current, 'large');
    assert.equal(result.calls, 512); assert.equal(result.statuses.SCRIPT_COUNT_BOUND, 1);
    assert.equal(result.statuses.CAPTURED, 64); assert.equal(result.statuses.TOTAL_BYTE_BOUND, 448);
    return result;
  } },
  { id: 'current-error-and-success-paths-keep-count-bound', async run() {
    const errors = await exercise(current, 'errors'), small = await exercise(current, 'small');
    for (const r of [errors, small]) { assert.equal(r.calls, 512); assert.equal(r.statuses.SCRIPT_COUNT_BOUND, 1); }
    assert.equal(errors.statuses.UNAVAILABLE, 512); assert.equal(small.statuses.CAPTURED, 512);
    return { errors, small };
  } },
], [process.argv[1]!, currentPath, originalPath, receiptPath]);
