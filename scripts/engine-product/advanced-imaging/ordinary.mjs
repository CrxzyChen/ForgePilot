import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {advancedFixture} from './fixture.mjs';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
const [bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N13',`advanced-ordinary-${attempt}`);mkdirSync(out);
const write=(name,v)=>writeFileSync(join(out,name),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const inventory=()=>{const r=spawnSync(process.platform==='win32'?'python':'python3',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
const processes=currentNativeProcesses;
const preflight=processes();write('preflight.json',preflight);assert.deepEqual(preflight,[]);
const before=inventory();write('host-inputs.json',before);
const delay=ms=>new Promise(r=>setTimeout(r,ms));const bounded=async(p,ms=30000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(timer)}};
const offscreen=async(folder,scratch,packagePath,request)=>{
 const target=join(folder,'offscreen');mkdirSync(target);
 const invoke=(name,args)=>{const r=spawnSync(exe,args,{cwd:scratch,encoding:'utf8',windowsHide:true,timeout:90000,maxBuffer:8*1024*1024});writeFileSync(join(target,name+'.log'),r.stdout+'\n'+r.stderr,{flag:'wx'});assert.equal(r.status,0,r.stderr);return r;};
 const observation=join(target,'runtime.json');invoke('headless',['--package',packagePath,'--observe-runtime',observation]);
 const snapshot=JSON.parse(readFileSync(observation)).renderSnapshot;assert(snapshot);const snapshotPath=join(target,'snapshot.json');writeFileSync(snapshotPath,JSON.stringify(snapshot));
 const capture=join(target,'capture.png');const result=invoke('snapshot',['--render-snapshot',snapshotPath,'--package',packagePath,'--asset-root',scratch,'--output',capture,'--width','320','--height','180']);
 const selected=JSON.parse(result.stdout.trim());assert.equal(selected.renderingFeatures.selection.actual,request.tier);assert.deepEqual(selected.renderingFeatures.selection.requested,request);assert(readFileSync(capture).length>512);
 const payload=JSON.parse(readFileSync(packagePath)),source={version:'scene-preview-source/1',owner:'n12-rendering-features',native:payload.runtime.native,scene:payload.scene};
 const sourceFile=join(target,'source.json');writeFileSync(sourceFile,JSON.stringify(source));const reports=[];
 for(const negative of [false,true]){
  const image=join(target,negative?'preview-negative.png':'preview.png');const child=spawn(exe,['--scene-source-preview-stdio',sourceFile,'--asset-root',scratch,'--output',image],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let stdout='',stderr='';child.stdout.on('data',b=>{stdout+=b});child.stderr.on('data',b=>{stderr+=b});const done=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
  try{
   let ready;await bounded((async()=>{while(!ready){assert.equal(child.exitCode,null,stderr);ready=stdout.split('\n').filter(Boolean).map(line=>{try{return JSON.parse(line)}catch{return null}}).find(r=>r?.kind==='ready');if(!ready)await delay(20)}})(),30000);
   assert.equal(ready.renderingFeatures.selection.actual,request.tier);assert.deepEqual(ready.renderingFeatures.selection.requested,request);
   if(negative){const next=structuredClone(source);next.native.rendering_features.postProcessing.reflections.steps-=1;const bytes=Buffer.from(JSON.stringify(next));writeFileSync(join(target,'state.json'),bytes);child.stdin.write(JSON.stringify({version:'scene-preview-control/5',requestId:'new-policy',sequence:1,snapshotHash:ready.snapshotHash,stateHash:createHash('sha256').update(bytes).digest('hex'),operation:'state'})+'\n');}else child.stdin.end();
   const exit=await bounded(done,30000);if(negative){assert.notEqual(exit.code,0);assert(stderr.includes('RENDER_FEATURE_COLD_SELECTION_REQUIRED'),stderr);}else assert.deepEqual(exit,{code:0,signal:null});
   assert(readFileSync(image).length>512);reports.push({negative,exit,selection:ready.renderingFeatures,imageSha256:sha(image)});
  }finally{if(child.exitCode===null){child.kill();await bounded(done)}writeFileSync(join(target,negative?'preview-negative.log':'preview.log'),stdout+'\n'+stderr,{flag:'wx'});}
 }
 return {status:'PASS',captureSha256:sha(capture),selection:selected.renderingFeatures,reports};
};
const results=[];
try{
 for(const variant of ['off','on'])for(const mode of ['player','studio']){
  const tier='enhanced',name=variant+'-'+mode,folder=join(out,name),parent=join(folder,'project'),observation=join(folder,'observation');mkdirSync(folder);mkdirSync(parent);mkdirSync(observation);
  const fixture=advancedFixture(parent,variant),root=fixture.root,uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
  let service,worker,child,client,exit,stderr='',retired=false,rpc,offscreenReport;const evidence=[];
  try{
   if(mode==='studio'){
    service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,windowCount:2,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
    const ready=await bounded(service.execute('player.preview.start',{quality:'high'}),120000);assert.equal(ready.status,'running');
    rpc=(window,command)=>service.window({version:'window-control/1',window,command});
   }else{
    const scratch=join(folder,'stage');mkdirSync(scratch);
    await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable:exe,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),90000);
    const packagePath=join(scratch,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:n12-rendering-features';
    offscreenReport=await offscreen(folder,scratch,packagePath,fixture.manifest.renderingFeatures);
    const payload=JSON.parse(readFileSync(packagePath));assert.deepEqual(payload.runtime.native.rendering_features,fixture.manifest.renderingFeatures);
    child=spawn(exe,['--package',packagePath,'--window-count','2','--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);
    rpc=async(window,command)=>(await client.request('window',{version:'window-control/1',window,command})).state.window;
   }
   const until=async f=>bounded((async()=>{for(;;){const r=await f();if(r)return r;await delay(80)}})(),30000);
   const list=await until(async()=>{const r=await rpc(0,{kind:'list'});return r.windows.length===2&&r.windows.every(w=>w.tick>=10&&w.renderer&&w.renderingFeatures)?r:null});
   const check=s=>{const r=s.renderingFeatures;assert(r);assert.equal(r.selection.version,'rendering-feature-selection/2');assert.equal(r.selection.reflections,variant==='on');assert.equal(r.selection.bloom,variant==='on');assert.deepEqual(r.selection.requested,fixture.manifest.renderingFeatures);assert.equal(r.selection.actual,tier);assert.equal(r.selection.automaticExposure,tier==='enhanced');assert.equal(r.selection.spatialLighting,tier==='enhanced');assert.equal(r.quality,'high');assert(r.deviceGeneration>=1);assert.equal(r.selection.reasons.length,tier==='base'?2:0);assert(r.selection.facts.backend);};
   list.windows.forEach(check);const [a,b]=list.windows.map(w=>w.display.id);assert.notEqual(a,b);assert.notEqual(list.windows[0].view,list.windows[1].view);assert.notEqual(list.windows[0].session,list.windows[1].session);evidence.push({name:'two-independent-selected-views',value:list});
   // These requests must respect both the logical OS minimum and the selected
   // physical rendering budget. The original 1x sizes and all assertions remain.
   const resizeExtent=(state,logical)=>{const scale=state.display.scale,[w,h]=logical.map(v=>Math.round(v*scale)),s=state.renderingFeatures.selection;const ratio=Math.min(1,s.maxEdge/w,s.maxEdge/h,Math.sqrt(s.maxPixels/(w*h)));return [w,h].map(v=>Math.round(Math.floor(v*ratio/scale)*scale));};
   const extentA=resizeExtent(list.windows[0],[900,600]),extentB=resizeExtent(list.windows[1],[720,480]);
   await rpc(a,{kind:'resize',size:extentA});await rpc(b,{kind:'resize',size:extentB});
   const sizes=await until(async()=>{const x=await rpc(a,{kind:'state'}),y=await rpc(b,{kind:'state'});return x.display.size[0]===extentA[0]&&y.display.size[0]===extentB[0]?[x,y]:null});sizes.forEach(check);assert(sizes.every(s=>s.display.generation>1&&s.display.scale>0));evidence.push({name:'actual-resize-and-os-scale',value:sizes});
   const suspended=await rpc(b,{kind:'lifecycle',event:'suspend'});assert(suspended.paused);await delay(200);const stable=await rpc(b,{kind:'state'});assert(stable.tick<=suspended.tick+1);check(stable);
   await rpc(b,{kind:'lifecycle',event:'resume'});const resumed=await until(async()=>{const r=await rpc(b,{kind:'state'});return r.tick>suspended.tick+2?r:null});check(resumed);evidence.push({name:'suspend-resume-preserves-feature-policy',value:resumed});
   const before=await rpc(a,{kind:'state'});await rpc(b,{kind:'close'});await until(async()=>{const r=await rpc(0,{kind:'list'});return r.windows.length===1?r:null});
   const continued=await until(async()=>{const r=await rpc(a,{kind:'state'});return r.tick>before.tick+2?r:null});check(continued);evidence.push({name:'retire-one-view-continue-other',value:continued});
   if(service){const stopped=await service.execute('player.preview.stop',{});assert.equal(stopped.status,'stopped');assert(stopped.processRetired&&!stopped.forced);}else{await client.request('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
   retired=true;const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const path=join(observation,reports[0]),report=JSON.parse(readFileSync(path));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));check(report);
   const result={name,status:'PASS',retired,frames:report.framesPresented,report:path,evidence,offscreen:offscreenReport};results.push(result);write(name+'.json',result);console.log('PASS',name,'ordinary windows, effects, resize, suspend/resume, independent retirement');
  }finally{if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit)}writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});writeFileSync(join(folder,'partial.json'),JSON.stringify({evidence,retired},null,2),{flag:'wx'});}
 }
 const postflight=processes();write('postflight.json',postflight);assert.deepEqual(postflight,[]);assert.equal(sha(exe),binding.sha256);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);assert.deepEqual(inventory(),before);
 write('result.json',{status:'PASS',binding:bindingArg,binarySha256:binding.sha256,sourcesUnchanged:true,cases:results,scriptSha256:sha(new URL(import.meta.url)),fixtureSha256:sha(new URL('./fixture.mjs',import.meta.url)),scope:'Ordinary release Player and Studio, explicit advanced off and on, two actual independent windows with alpha-mask geometry/depth/exposure/spatial input. Actual resizing and observed OS scale; no claim of physical cross-DPI monitors, performance or device qualification.'});
}catch(e){write('failure.json',{status:'FAIL',error:String(e),stack:e.stack,completed:results});throw e;}
