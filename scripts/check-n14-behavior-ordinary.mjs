/** Actual ordinary Player / Studio NativePreview, with committed save evidence. */
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {behaviorFixture,assertLifecycleState} from './check-n14-behavior-fixture.mjs';
import {NativePreviewService} from '../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../studio/workspace/native-texture-preparation.ts';
const [bindingArg,attempt]=process.argv.slice(2);assert(bindingArg&&attempt);
const binding=JSON.parse(readFileSync(bindingArg));const executable=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');assert.equal(sha(executable),binding.sha256);assert.equal(binding.buildProfile,'release');
for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N14/09-behavior-lifecycle','ordinary-'+attempt);mkdirSync(out,{recursive:true});assert(!existsSync(join(out,'result.json')));
const put=(name,v)=>writeFileSync(join(out,name),JSON.stringify(v,null,2)+'\n');
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=90000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(timer)}};
const rows=[];const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
function stateInSave(value){if(value?.state?.systems?.['fixture:control'])return value.state.systems['fixture:control'];for(const v of Object.values(value??{})){if(v&&typeof v==='object'){const found=stateInSave(v);if(found)return found;}if(typeof v==='string'&&v.startsWith('{')){try{const found=stateInSave(JSON.parse(v));if(found)return found;}catch{}}}return null;}
try{
 for(const host of ['player','studio']){
  const folder=join(out,host),root=join(folder,'project');mkdirSync(root,{recursive:true});const fixture=behaviorFixture(root);
  const typed=spawnSync(process.execPath,[resolve('node_modules/typescript/bin/tsc'),'--noEmit','--strict','--skipLibCheck','--target','es2022','--module','commonjs',join(root,'scripts/game-sdk.d.ts'),fixture.script],{encoding:'utf8',windowsHide:true});writeFileSync(join(folder,'types.log'),typed.stdout+'\n'+typed.stderr);assert.equal(typed.status,0,typed.stdout+typed.stderr);
  const saves=host==='studio'?join(root,'.aigame/local/native-preview-saves'):join(folder,'saves');
  for(const reopen of [false,true]){
   const name=host+(reopen?'-exit-load':'-journey'),observation=join(folder,name);mkdirSync(observation);
   const values=reopen?[8,9]:[1,2,3,4,5,6,7];const tape={version:'native-input-replay/1',events:values.flatMap((value,i)=>[{atMs:3000+i*2000,action:'input:life',value},{atMs:3200+i*2000,action:'input:life',value:0}])};
   const previous=process.env.AIGAME_NATIVE_INPUT_REPLAY;process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(tape);
   let service,worker,child,client,exit,stderr='';const samples=[];
   try{
    let state;
    if(host==='studio'){
     service=new NativePreviewService({projectRoot:root,executable,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
     const started=await bounded(service.execute('player.preview.start',{quality:'high'}),120000);assert.equal(started.status,'running');state=async()=>{const r=await service.execute('player.preview.status',{});assert(['running','paused'].includes(r.status),JSON.stringify(r));return r;};
    }else{
     const scratch=join(folder,'stage-'+Number(reopen));mkdirSync(scratch);
     await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}));
     const packagePath=join(scratch,'player.json');await prepareNativeTextures(executable,packagePath);const owner='preview:n14-behavior';
     child=spawn(executable,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',saves,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
     child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready);
     state=async()=>{const r=(await client.request('read-state')).state;assert(!r.failed,JSON.stringify(r));return r;};
    }
    const saved=join(saves,reopen?'exitproof.json':'verified.json');
    await bounded((async()=>{while(!existsSync(saved)){samples.push(await state());await delay(150)}})(),60000);
    const savedBytes=JSON.parse(readFileSync(saved));const flow=stateInSave(savedBytes);assert(flow,'behavior observations in ordinary save');assertLifecycleState(assert,flow,reopen?4:2);
    if(service)await service.execute('player.preview.pause',{});else await client.request('pause');const tick=(await state()).tick;await delay(150);assert.equal((await state()).tick,tick);
    if(service){await service.execute('player.preview.step',{});await service.execute('player.preview.resume',{});const stopped=await service.execute('player.preview.stop',{});assert(stopped.processRetired&&!stopped.forced);}else{await client.request('step');await client.request('resume');await client.request('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
    const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));
    rows.push({name,status:'PASS',framesPresented:report.framesPresented,retirement:report.retirement,saveSha256:sha(saved),flow,tick,samples,observation:join(observation,reports[0]),replay:tape});put('partial.json',rows);
   }finally{if(previous===undefined)delete process.env.AIGAME_NATIVE_INPUT_REPLAY;else process.env.AIGAME_NATIVE_INPUT_REPLAY=previous;if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit)}writeFileSync(join(observation,'stderr.log'),stderr);}
  }
 }
 for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
 put('result.json',{status:'PASS',target:process.platform,binding:bindingArg,binary:binding.sha256,rows,scope:'Actual ordinary native windows and shared Application replacement; semantic replay, not physical input or performance qualification.'});console.log(JSON.stringify({status:'PASS',out,cases:rows.length}));
}catch(e){put('failure.json',{status:'FAIL',error:String(e),stack:e.stack,rows});throw e;}
