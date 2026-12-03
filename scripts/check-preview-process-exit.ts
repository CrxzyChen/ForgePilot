import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startPreviewProcess } from '../studio/runtime-host/adapters/preview-process.ts';
import { ProjectError } from '../studio/contracts/project.ts';
const out = mkdtempSync(resolve('artifacts/preview-process-exit-'));
const worker = join(out, 'worker.mjs');
writeFileSync(worker, `process.once('message',value=>{
 if(value.mode==='exit'){process.stderr.write('x'.repeat(5000)+'TAIL',()=>process.exit(23));}
 else if(value.mode==='output'){process.stderr.write('x'.repeat(17000));setInterval(()=>{},1000);}
 else setInterval(()=>{},1000);
});`);
function start(mode: string) {
  return startPreviewProcess({ mode }, { workerUrl: pathToFileURL(worker), validInput: true,
    matches: () => false, decodeError: () => undefined,
    error: (code, message, details) => new ProjectError('TEST_' + code, message, details) });
}
const exited = start('exit');
await assert.rejects(exited.result, (reason: any) => {
  assert.equal(reason.code, 'TEST_PROCESS_FAILED');
  assert.equal(reason.details.version, 'preview-process-exit/1');
  assert.equal(reason.details.exitCode, 23); assert.equal(reason.details.signal, null);
  assert.equal(reason.details.stderrBytes, 5004); assert.equal(Buffer.byteLength(reason.details.stderrTail), 4096);
  assert.equal(Buffer.byteLength(reason.details.stderrHead), 1024);
  assert.equal(reason.details.stderrTruncated, false); assert(reason.details.stderrTail.endsWith('TAIL')); return true;
});
await exited.closed;
const output = start('output'); await assert.rejects(output.result, { code: 'TEST_OUTPUT_LIMIT' }); await output.closed;
const cancelled = start('cancel'); cancelled.cancel(); await assert.rejects(cancelled.result, { code: 'TEST_CANCELLED' }); await cancelled.closed;
const report = { status: 'PASS', cases: ['exact-exit-and-bounded-tail', 'unchanged-output-limit', 'cancelled-owner-closed'] };
writeFileSync(join(out, 'result.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ out, ...report }));
