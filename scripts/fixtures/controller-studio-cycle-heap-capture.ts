import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';

/** Fixture-owned passive isolate/backing-store observation. No object dump,
 * forced collection, alternate runtime or production diagnostic API. */
export async function captureControllerStudioCycleHeap(output:string,root:string,files:string[]){
 mkdirSync(output,{recursive:true});const worker=join(output,'cycle-heap-worker.ts'),workerLog=join(output,'worker-heap.jsonl');
 writeFileSync(worker,`import{appendFileSync}from'node:fs';import{parentPort,threadId}from'node:worker_threads';
if(!parentPort)throw Error('HEAP_DIAGNOSTIC_OWNER_MISSING');const original=parentPort.postMessage.bind(parentPort);let lease=0,recordedFull=false,records=0;
const record=(lease,phase,tick)=>{if(++records>12)throw Error('HEAP_DIAGNOSTIC_RECORD_OVERFLOW');appendFileSync(${JSON.stringify(workerLog)},JSON.stringify({lease,phase,tick,pid:process.pid,threadId,atEpochMs:performance.timeOrigin+performance.now(),memory:process.memoryUsage(),scope:'heap fields describe this worker isolate; rss includes entire owner process'})+'\\n')};
parentPort.postMessage=(message,...args)=>{const result=original(message,...args);if(message?.kind==='reply'){
 if(message.id===0&&message.value?.scenePath){lease++;recordedFull=false;}
 if(message.tick>=720&&!recordedFull){recordedFull=true;record(lease,'full-committed',message.tick);}
 if(message.value?.observation===null&&message.value?.transport){const disposedLease=lease,tick=message.tick;record(disposedLease,'disposed',tick);setTimeout(()=>record(disposedLease,'disposed-after500ms',tick),500);}
}return result};
await import(${JSON.stringify(resolve('studio/workspace/runtime-session-worker.ts').replaceAll('\\','/'))});
`);files.push(worker);
 const sourcePath='scripts/fixtures/controller-studio-cycle-capture.ts';let body=readFileSync(sourcePath,'utf8');
 const reader="let body=readFileSync(sourcePath,'utf8');";assert.equal(body.split(reader).length,2);
 const workerNeedle="diagnostic?.worker??'studio/workspace/runtime-session-worker.ts'";
 body=body.replace(reader,reader+`\n assert.equal(body.split(${JSON.stringify(workerNeedle)}).length,2);body=body.replace(${JSON.stringify(workerNeedle)},${JSON.stringify('diagnostic?.worker??'+JSON.stringify(resolve(worker)))});`);
 assert.equal(body.split(' const cycleMain=`').length,2);body=body.replace(' const cycleMain=`',' let cycleMain=`');
 const mainHook=' body=body.replace(mainHook,',osNeedle=' const os=await observeWindowProcesses(survivors,false),summary=summarizeWindowObservation(os);';assert.equal(body.split(mainHook).length,2);
 const heap=` const heapObservedAt=performance.now(),heap=process.memoryUsage();let rendererHeap;
 try{if(!w.webContents.debugger.isAttached())w.webContents.debugger.attach('1.3');rendererHeap={status:'MEASURED',...await w.webContents.debugger.sendCommand('Runtime.getHeapUsage')};}catch(error){rendererHeap={status:'NOT_RUN',error:String(error)}}
 const heapObserverMs=performance.now()-heapObservedAt;
${osNeedle}`;
 const returnNeedle='return{index,full,runtimeIdentity,idle,stopCommandMs,releasedMs,afterRuntimeExit,os,summary};';
 body=body.replace(mainHook,` assert.equal(cycleMain.split(${JSON.stringify(osNeedle)}).length,2);cycleMain=cycleMain.replace(${JSON.stringify(osNeedle)},${JSON.stringify(heap)});
 assert.equal(cycleMain.split(${JSON.stringify(returnNeedle)}).length,2);cycleMain=cycleMain.replace(${JSON.stringify(returnNeedle)},${JSON.stringify(returnNeedle.replace('os,summary','os,summary,heapObservedAt,heap,rendererHeap,heapObserverMs'))});
`+mainHook);
 const module=join(output,'cycle-heap-harness.mjs');await build({stdin:{contents:body,loader:'ts',resolveDir:resolve(dirname(sourcePath))},outfile:module,bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent'});files.push(module);
 const fixture=await import(pathToFileURL(module).href),raw=await fixture.captureControllerStudioCycles(output,root,files);assert(existsSync(workerLog));files.push(workerLog);return{raw,workerLog};
}
