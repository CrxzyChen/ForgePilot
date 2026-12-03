import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeSessionHost} from '../../studio/runtime-host/native-session-host.ts';
import {createHostPresentationDecoders} from '../../studio/presentation/host-presentation-decoders.ts';
import {createNativeAccessFixture} from '../r10/native-access-fixture.ts';
import {runEngineGate} from '../engine/evidence.ts';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-stdio-receipts-')),root=join(out,'project'),files=[];
createNativeAccessFixture(root);const binary=resolve('target/debug/game-runtime.exe');
const deps=await build({entryPoints:[import.meta.filename,'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','worker-stdio-receipts','ACTUAL_PRIVATE_COUNTER_AND_RETIREMENT_RECEIPT_CORRUPTION_REJECTED',[
    ['missing-work','delete message.pipeWork;',false],
    ['negative-work','message.pipeWork.pipeChunks=-1;',false],
    ['nonconserved-work','message.pipeWork.pipeBytes++;',false],
    ['extra-work','message.pipeWork.hidden=0;',false],
    ['empty-retirement','message.value.pipeResidency={};',true],
    ['live-retirement','message.value.pipeResidency.sockets=1;',true],
  ].map(([id,mutation,dispose])=>({id,async run(){
    const worker=join(out,id+'.mjs');
    writeFileSync(worker,`import{parentPort}from'node:worker_threads';const post=parentPort.postMessage.bind(parentPort);let injected=false;parentPort.postMessage=(message,...rest)=>{if(!injected&&message.kind==='reply'&&message.id>0&&!message.error${dispose?'&&message.value?.pipeResidency':''}){injected=true;${mutation}}return post(message,...rest)};await import(${JSON.stringify(pathToFileURL(resolve('studio/workspace/runtime-session-worker.ts')).href)});`);files.push(worker);
    const host=await NativeSessionHost.open(root,binary,{}, {workerUrl:pathToFileURL(worker),decoders:createHostPresentationDecoders}),pid=host.pid;
    try{
      if(dispose)await assert.rejects(host.close(),{code:'NATIVE_HOST_DISPOSE_INVALID'});
      else await assert.rejects(host.advance([[]]),{code:'NATIVE_HOST_PROTOCOL'});
    }finally{await host.close();}
    assert.throws(()=>process.kill(pid,0));assert.deepEqual(host.residency,{worker:0,native:0,requests:0});return{pid,rejected:true,actualChildRetired:true,residency:host.residency};
  }})),[import.meta.filename,binary,'docs/development/contracts/N08-WORKER-STDIO.json',...Object.keys(deps.metafile.inputs).map(p=>resolve(p)),...readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))],()=>files);
await NativeSessionHost.shutdownIdleWorkers();
assert(readFileSync('docs/development/contracts/N08-WORKER-STDIO.json','utf8').includes('FROZEN_BEFORE_IMPLEMENTATION'));
