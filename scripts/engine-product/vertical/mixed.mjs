import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {mixedFixture} from './fixture.mjs';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
const [bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N12',`vertical-mixed-${attempt}`);mkdirSync(out);
const write=(name,v)=>writeFileSync(join(out,name),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const inventory=()=>{const r=spawnSync(process.platform==='win32'?'python':'python3',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
const processes=currentNativeProcesses;
const preflight=processes();write('preflight.json',preflight);assert.deepEqual(preflight,[]);
const before=inventory();write('host-inputs.json',before);
const delay=ms=>new Promise(r=>setTimeout(r,ms));const bounded=async(p,ms=30000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(timer)}};
const results=[];
try{
 for(const n of [3])for(const mode of ['player','studio']){
  const name=mode,folder=join(out,name),parent=join(folder,'project'),observation=join(folder,'observation');mkdirSync(folder);mkdirSync(parent);mkdirSync(observation);
  const fixture=mixedFixture(parent),root=fixture.root,uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
  const typed=spawnSync(process.execPath,[resolve('node_modules/typescript/bin/tsc'),'--noEmit','--strict','--skipLibCheck','--target','es2022','--module','commonjs',join(root,'scripts/game-sdk.d.ts'),fixture.script],{encoding:'utf8',windowsHide:true});writeFileSync(join(folder,'types.log'),typed.stdout+'\n'+typed.stderr);assert.equal(typed.status,0,typed.stdout+typed.stderr);
  let service,worker,child,client,exit,stderr='',retired=false;const samples=[];
  const saves=mode==='studio'?join(root,'.aigame/local/native-preview-saves'):join(folder,'saves');
  try{
   let state;
   if(mode==='studio'){
    service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
    const ready=await bounded(service.execute('player.preview.start',{quality:'high'}),120000);assert.equal(ready.status,'running');
    state=async()=>{const r=await service.execute('player.preview.status',{});assert(['running','paused'].includes(r.status),JSON.stringify(r));return r;};
   }else{
    const scratch=join(folder,'stage');mkdirSync(scratch);
    await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable:exe,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),90000);
    const packagePath=join(scratch,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:n12-vertical-'+n;
    const payload=JSON.parse(readFileSync(packagePath));assert.equal(payload.runtime.native.program.audio.version,'native-audio-controls/3');assert.equal(payload.runtime.native.program.audio.voices.length,32);
    child=spawn(exe,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',saves,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);
    state=async()=>{const r=(await client.request('read-state')).state;assert(!r.failed,JSON.stringify(r));return r;};
   }
   await bounded((async()=>{while((await state()).tick<100)await delay(60)})(),30000);
   if(service)await service.execute('player.preview.pause',{});else await client.request('pause');
   const pauseTick=(await state()).tick;await delay(250);assert.equal((await state()).tick,pauseTick);
   if(service)await service.execute('player.preview.resume',{});else await client.request('resume');
   let peak=0,restored=false;
   await bounded((async()=>{for(;;){const r=await state();samples.push(r);if(peak>=590&&r.tick<450)restored=true;peak=Math.max(peak,r.tick);if(restored&&r.tick>=570)break;await delay(80)}})(),90000);
   assert(restored);assert(existsSync(join(saves,'audio-routing.json')));const saveHash=sha(join(saves,'audio-routing.json'));
   if(service){const stopped=await service.execute('player.preview.stop',{});assert.equal(stopped.status,'stopped');assert(stopped.processRetired&&!stopped.forced);}else{await client.request('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
   retired=true;const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));
   const ui=report.nativeUiRetirement;assert.equal(ui.status,'completed');assert(ui.before.fontSet.bytes>20_000_000);assert(ui.gpuCacheEntriesRetired>0);assert.equal(ui.before.paintNodesBuilt,fixture.fonts.doc.nodes.length);assert(ui.after.closed);assert.deepEqual(ui.after.glyphResidency,{entries:0,payloadBytes:0,leasedEntries:0});
   const atlas=report.renderService.staticResources.glyphAtlas,after=report.renderService.staticResources.afterRetirement.glyphAtlas;assert(atlas.work.pagesCreated>0);assert(atlas.work.glyphUploads>atlas.work.pagesCreated);assert.equal(after.pages,0);assert.equal(after.entries,0);assert.equal(after.pendingGlyphs,0);
   assert.equal(report.renderingFeatures.selection.actual,'base');assert.equal(report.renderingFeatures.selection.requested.effects.automaticExposure,'off');

   const result={name,status:'PASS',retired,restored,pauseTick,peakTick:peak,finalTick:samples.at(-1).tick,frames:report.framesPresented,report:join(observation,reports[0]),saveSha256:saveHash,scriptSha256:sha(fixture.script),samples};results.push(result);write(name+'.json',result);console.log('PASS',name,'bus routing/filter/solo/bypass, spatial pan, pause/seek, file save/load, retirement');
  }finally{if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit)}writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});writeFileSync(join(folder,'partial.json'),JSON.stringify({samples,retired},null,2),{flag:'wx'});}
 }
 const postflight=processes();write('postflight.json',postflight);assert.deepEqual(postflight,[]);assert.equal(sha(exe),binding.sha256);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);assert.deepEqual(inventory(),before);
 write('result.json',{status:'PASS',binding:bindingArg,binarySha256:binding.sha256,sourcesUnchanged:true,cases:results,scriptSha256:sha(new URL(import.meta.url)),fixtureSha256:sha(new URL('./fixture.mjs',import.meta.url)),scope:'One source-compiled mixed ordinary session: 2D shape and 3D mesh, base Rendering tier, project multilingual text/atlas,32-voice audio/3 routing via original SDK script, actual file save/load and all-owner retirement. No new runtime, physical device or performance qualification.'});
}catch(e){write('failure.json',{status:'FAIL',error:String(e),stack:e.stack,completed:results});throw e;}
