import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,cpSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {createHostPresentationDecoders} from '../../studio/presentation/host-presentation-decoders.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-render-field-receipts-')),root=join(out,'project'),files=[];
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-OumiAu/prepared.json';
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const [p,h] of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h);
cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-OumiAu/fixture/mixed'),root,{recursive:true});
const binary=resolve('target/debug/game-runtime.exe');
const deps=await build({entryPoints:[import.meta.filename,'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','worker-render-field-receipts','ACTUAL_CORRUPT_WORKER_FIELD_RECEIPTS_FAIL_SESSION_AND_RETIRE_CHILD',[
  ['wrong-base-serial',1,'p.baseSerial++;'],
  ['unknown-inherited-field',91,"if(!p.updates.drawables.length)throw Error('NO_ACTUAL_UPDATE');p.updates.drawables[0].keys.push('missing-inherited-field');"],
  ['late-controller-number',122,"if(!p.updates.drawables.length)throw Error('NO_ACTUAL_UPDATE');const b=p.delivery.values??p.delivery.delivery?.controller.values??p.delivery.controller?.values;if(!b)throw Error('NO_NUMERIC_BUFFER');new DataView(b).setFloat64(b.byteLength-8,NaN,true);"],
].map(([id,tick,mutation])=>({id,async run(){
  const worker=join(out,id+'.mjs');
  writeFileSync(worker,`import{parentPort}from'node:worker_threads';const post=parentPort.postMessage.bind(parentPort);let injected=false;parentPort.postMessage=(message,...rest)=>{const p=message.presentation?.render;if(!injected&&message.kind==='reply'&&message.id>0&&!message.error&&message.tick===${tick}){if(p?.version!=='native-worker-render-fields/1')throw Error('NO_FIELD_ENVELOPE');injected=true;${mutation}}return post(message,...rest)};await import(${JSON.stringify(pathToFileURL(resolve('studio/workspace/runtime-session-worker.ts')).href)});`);files.push(worker);
  const host=await NativeSessionHost.open(root,binary,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'}, {workerUrl:pathToFileURL(worker),decoders:createHostPresentationDecoders}),pid=host.pid;
  let code;
  try {
    for(let n=1;n<tick;n++){const reply=await host.advanceSummary([[]]);assert.equal(reply.failure,null);}
    await assert.rejects(host.advanceSummary([[]]),error=>{code=error.code;return code===(id==='late-controller-number'?'NATIVE_CONTROLLER_WIRE_INVALID':'NATIVE_HOST_PROTOCOL');});
    assert.equal(host.tick,tick-1);assert.equal(host.renderSnapshot(0,0),undefined);
    await assert.rejects(host.advanceSummary([[]]));
  }finally{await host.close();}
  assert.throws(()=>process.kill(pid,0));assert.deepEqual(host.residency,{worker:0,native:0,requests:0});
  return{pid,rejectedAtTick:tick,code,noContinuation:true,actualChildRetired:true,residency:host.residency};
}})),[...Object.keys(deps.metafile.inputs),binary,preparedPath,...Object.keys(prepared.projectHashes),'docs/development/contracts/N08-WORKER-RENDER-FIELDS.json'],()=>files);
await NativeSessionHost.shutdownIdleWorkers();
