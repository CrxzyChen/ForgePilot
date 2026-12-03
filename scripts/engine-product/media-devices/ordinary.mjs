// Ordinary Player/NativePreviewService media flow; captures no camera or screenshots.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync,chmodSync,statSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {audioAdvancedFixture} from '../audio-advanced/fixture.mjs';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
const[bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),harness=sha(new URL(import.meta.url));
assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
if(process.platform!=='win32')chmodSync(exe,statSync(exe).mode|0o100);
const out=resolve('artifacts/engine-product/N13',`media-devices-ordinary-${attempt}`);mkdirSync(out);
const write=(n,v)=>writeFileSync(join(out,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=30000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(timer)}};
const inventory=()=>{const x=spawnSync(process.platform==='win32'?'python':'python3',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(x.status,0);return JSON.parse(x.stdout)};
const before=inventory();write('host-inputs.json',before);assert.deepEqual(currentNativeProcesses(),[]);const cases=[];
try{for(const mode of ['player','studio']){
 const folder=join(out,mode),parent=join(folder,'project'),observation=join(folder,'observation');mkdirSync(folder);mkdirSync(parent);mkdirSync(observation);
 const fixture=audioAdvancedFixture(parent),root=fixture.root,uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),mediaRoot=resolve('fixtures/engine/media');
 let service,worker,child,client,exit,stderr='',terminal;const evidence={name:mode};
 try{
  let state,control,media;
  if(mode==='studio'){
   service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,mediaRoot,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
   assert.equal((await bounded(service.execute('player.preview.start',{quality:'high'}),120000)).status,'running');
   state=()=>service.execute('player.preview.status',{});control=op=>service.execute('player.preview.'+op,{});media=r=>service.media(r);
  }else{
   const stage=join(folder,'stage');mkdirSync(stage);
   await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch:stage,executable:exe,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),90000);
   const packagePath=join(stage,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:media-'+mode;
   child=spawn(exe,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--media-root',mediaRoot,'--save-root',join(folder,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:stage,windowsHide:true,stdio:['pipe','pipe','pipe']});
   child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);
   state=async()=>(await client.request('read-state')).state;control=op=>client.request(op);media=async r=>(await client.media(r)).state.media;
  }
  const command=(kind,fields={})=>media({version:'media-control/1',command:{kind,...fields}});
  const until=predicate=>bounded((async()=>{for(;;){const v=await command('status');if(predicate(v))return v;await delay(15)}})());
  await bounded((async()=>{while((await state()).tick<20)await delay(30)})());
  evidence.capabilities=await command('capabilities');assert.equal(evidence.capabilities.capabilities.xr,'UNSUPPORTED');assert.equal(evidence.capabilities.capabilities.camera,process.platform==='win32');
  for(const kind of ['inventory','camera'])await assert.rejects(()=>command(kind,kind==='camera'?{endpoint:'camera:denied',width:320,height:240,fps:30}:{}),e=>e.code==='CAMERA_PERMISSION_DENIED');
  evidence.denied=await command('status');assert.equal(evidence.denied.frames,0);assert.equal(evidence.denied.active,false);
  await assert.rejects(()=>command('video',{path:'../outside.bin'}),e=>e.code==='MEDIA_PATH_INVALID');
  if(mode==='studio')await bounded((async()=>{for(;;){const s=await state();if(s.tick>=560&&s.tick<590)break;await delay(15)}})());
  await control('pause');
  if(mode==='studio'){while((await state()).tick<599)await control('step');assert.equal((await state()).tick,599);assert(existsSync(join(root,'.aigame/local/native-preview-saves/audio-routing.json')));}
  const tick=(await state()).tick;await command('video',{path:'colors.bin'});
  evidence.playing=await until(v=>v.frames>=3&&v.gpu.ready&&v.gpu.draws>0);assert.equal((await state()).tick,tick,'media time must not advance authority');
  if(mode==='player'){
   await command('pause');evidence.paused=await until(v=>!v.active&&v.gpu.ready&&!v.gpu.live);const frames=evidence.paused.frames;await delay(100);assert.equal((await command('status')).frames,frames);
   await command('seek',{frame:150});await command('resume');evidence.seeked=await until(v=>v.frames>frames&&v.gpu.live&&v.gpu.generation>evidence.playing.generation);
   await command('stop');evidence.stopped=await until(v=>!v.active&&!v.gpu.live);assert(evidence.stopped.gpu.retired>=2);
   await command('video',{path:'colors.bin'});await command('seek',{frame:299});evidence.ended=await until(v=>v.status==='ended'&&!v.gpu.live);
   await command('video',{path:'colors.bin'});evidence.beforeExit=await until(v=>v.active&&v.gpu.live);
  }else{
   await control('resume');evidence.replacement=await until(v=>v.status==='scene-replaced'&&!v.active&&!v.gpu.live);assert(evidence.replacement.gpu.retired>=1);
   await assert.rejects(()=>command('video',{path:'colors.bin'}),e=>e.code==='MEDIA_SCENE_RETIRED');evidence.afterLoad=await state();assert(evidence.afterLoad.tick<599);await delay(100);assert((await state()).tick>evidence.afterLoad.tick);
  }
  if(service){const stopped=await control('stop');assert.equal(stopped.status,'stopped');assert(stopped.processRetired&&!stopped.forced);terminal=stopped.terminal;}
  else{terminal=(await client.request('close')).state;assert.deepEqual(await bounded(exit),{code:0,signal:null});}
  assert.equal(terminal.media.active,false);assert.equal(terminal.media.gpu.live,false);assert(terminal.media.gpu.retired>0);evidence.terminal=terminal;
  const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));
  evidence.framesPresented=report.framesPresented;evidence.retired=true;evidence.status='PASS';cases.push(evidence);write(mode+'.json',evidence);console.log('PASS',mode);
 }finally{if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit);}writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});writeFileSync(join(folder,'partial.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});}
}
 assert.deepEqual(currentNativeProcesses(),[]);assert.deepEqual(inventory(),before);for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);assert.equal(sha(new URL(import.meta.url)),harness);
 write('result.json',{status:'PASS',scriptSha256:harness,fixtureSha256:sha('fixtures/engine/media/colors.bin'),binarySha256:binding.sha256,sourcesUnchanged:true,cases,scope:'Ordinary native Player and Studio NativePreviewService; synthetic video plus explicit camera denial. No camera acquired, XR device, fresh full Electron/mobile, performance or device qualification.'});
}catch(e){write('failure.json',{status:'FAIL',error:String(e),stack:e.stack,completed:cases});throw e;}
