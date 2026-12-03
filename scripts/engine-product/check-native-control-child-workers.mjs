import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runEngineGate } from '../engine/evidence.ts';

const executable = resolve(process.argv[2]), out = mkdtempSync(resolve('artifacts/engine-product/N08/native-control-child-preflight-'));
const contractPath = resolve('docs/development/contracts/N08-NATIVE-CONTROL-CHILD-WORKERS.json');
const helper = resolve('scripts/engine-product/native-control-child-workers.mjs'), entry = join(out, 'preflight.mjs');
const contract = JSON.parse(readFileSync(contractPath, 'utf8'));
writeFileSync(entry, `import assert from 'node:assert/strict';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {startChildWorkerObservation} from ${JSON.stringify(pathToFileURL(helper).href)};
const observer=startChildWorkerObservation(${JSON.stringify(out)},${JSON.stringify(contract.limits)});
const worker=new Worker("const{parentPort}=require('node:worker_threads');global.fixture=Array.from({length:16384},(_,i)=>({i}));parentPort.postMessage('ready');parentPort.once('message',()=>parentPort.close());",{eval:true});
try {
 assert.deepEqual(await once(worker,'message'),['ready']);
 await observer.sample({boundary:'preflight'});
 const exit=once(worker,'exit');worker.postMessage('close');assert.deepEqual(await exit,[0]);
 const result=await observer.stop();assert.equal(result.status,'RECORDED_DIAGNOSTIC');assert.equal(result.created,1);
 const sample=result.rows.find(r=>r.kind==='sample'&&r.label.boundary==='preflight');
 assert(sample.heap.used_heap_size>0&&sample.heap.total_physical_size>0);assert(sample.cpu.user>=0&&sample.cpu.system>=0);
 assert(result.rows.some(r=>r.kind==='exit'&&r.code===0));assert(result.rows.some(r=>r.kind==='boundary-complete'&&r.label.boundary==='preflight'));
 await assert.rejects(observer.sample({boundary:'after-stop'}),/CHILD_OBSERVER_STOPPED/);
 await assert.rejects(observer.stop(),/CHILD_OBSERVER_ALREADY_STOPPED/);
}finally{if(worker.threadId!==-1)await worker.terminate();}
`);
await runEngineGate('N08', 'engine-product-development/1', 'native-control-child-workers', 'DIAGNOSTIC_OBSERVER_PREFLIGHT_ONLY', [
  { id: 'actual-electron-worker-counters-boundary-and-normal-retirement', run() {
    const run = spawnSync(executable, [entry], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '' }, windowsHide: true, encoding: 'utf8', timeout: 15000 });
    writeFileSync(join(out, 'process.json'), JSON.stringify({ status: run.status, signal: run.signal, error: run.error?.message, stdout: run.stdout, stderr: run.stderr }, null, 2));
    assert.equal(run.status, 0, run.stderr || run.error?.message);
    const report = JSON.parse(readFileSync(join(out, 'child-workers.json'), 'utf8'));
    assert.equal(report.status, 'RECORDED_DIAGNOSTIC'); assert(report.versions.electron); assert.equal(report.created, 1);
    return { output: out, versions: report.versions, created: report.created, qualification: 'NOT_RUN' };
  } },
], [process.argv[1], executable, helper, contractPath, entry], () => ['process.json', 'child-workers.json'].map(n => join(out, n)));
