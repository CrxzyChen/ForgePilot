/** Same authored resources, ordinary native windows, new-process save/load. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync,cpSync} from 'node:fs';
import {join,resolve,dirname,relative,sep} from 'node:path';
import {NativePreviewService} from '../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../studio/workspace/native-texture-preparation.ts';
const [bindingArg,attempt,sourceArg]=process.argv.slice(2);assert(bindingArg&&attempt&&sourceArg);
const binding=JSON.parse(readFileSync(bindingArg)),executable=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');assert.equal(sha(executable),binding.sha256);assert.equal(binding.buildProfile,'release');
for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N14/06-save-recovery','ordinary-'+attempt);assert(!existsSync(out));mkdirSync(out,{recursive:true});
const put=(name,v)=>writeFileSync(join(out,name),JSON.stringify(v,null,2)+'\n');const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=120000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(timer)}};
const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),rows=[];
function decoded(value){if(typeof value==='string'&&value.startsWith('{')){try{return decoded(JSON.parse(value))}catch{}}if(Array.isArray(value))return value.map(decoded);if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).map(([k,v])=>[k,decoded(v)]));return value;}
function find(value,predicate){if(value&&typeof value==='object'){if(predicate(value))return value;for(const v of Object.values(value)){const found=find(v,predicate);if(found)return found;}}return null;}
try{
 for(const host of ['player','studio']){
  const folder=join(out,host),root=join(folder,'project');mkdirSync(root,{recursive:true});const original=resolve(sourceArg);
  cpSync(original,root,{recursive:true,filter:p=>!relative(original,p).split(sep).some(x=>['.aigame','.git','out','node_modules'].includes(x))});
  const catalog=JSON.parse(readFileSync(join(root,'ui/catalog.json')));
  const saves=host==='studio'?join(root,'.aigame/local/native-preview-saves'):join(folder,'saves');
  let savedCharacter;
  for(const reopen of [false,true]){
   const name=reopen?'exit-load':'save',observation=join(folder,name);mkdirSync(observation);
   // Replacement explicitly rejects input while its resource barrier is pending.
   // Leave the declared functional scenario time to settle; the original 180ms
   // rejection is retained separately, never interpreted as a performance gate.
   const tape={version:'native-input-replay/1',events:(reopen?[[3000,'input:save-recovery',3],[8000,'input:save-recovery',4]]:[[2500,'input:save-recovery',1],[6500,'input:primary-action',1],[9000,'input:save-recovery',2]]).flatMap(([atMs,action,value])=>[{atMs,action,value},{atMs:atMs+((action==='input:save-recovery'&&(value===1||value===3))?2500:180),action,value:0}])};
   const previous=process.env.AIGAME_NATIVE_INPUT_REPLAY;process.env.AIGAME_NATIVE_INPUT_REPLAY=JSON.stringify(tape);
   let service,worker,child,client,exit,stderr='',stdout='';const samples=[];
   try{
    let state;
    if(host==='studio'){
     service=new NativePreviewService({projectRoot:root,executable,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
     assert.equal((await bounded(service.execute('player.preview.start',{quality:'high'}))).status,'running');
     state=async()=>{const r=await service.execute('player.preview.status',{});assert(['running','paused'].includes(r.status),JSON.stringify(r));return r;};
    }else{
     const stage=join(folder,'stage-'+Number(reopen));mkdirSync(stage);
     await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch:stage,executable,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}));
     for(const f of catalog.font.fonts)assert.equal(sha(join(stage,f.path)),f.sha256);
     const packagePath=join(stage,'player.json');await prepareNativeTextures(executable,packagePath);const owner='preview:n14-save-recovery';
     child=spawn(executable,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',saves,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')}),...(process.env.N14_SAVE_TRACE?['--native-window-input-trace']:[])],{cwd:stage,windowsHide:true,stdio:['pipe','pipe','pipe']});
     child.stdout.on('data',b=>{stdout=(stdout+b).slice(-2*1024*1024)});child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready);
     state=async()=>{const r=(await client.request('read-state')).state;assert(!r.failed,JSON.stringify(r));return r;};
    }
    const saved=join(saves,reopen?'proof.json':'campaign.json');
    await bounded((async()=>{while(!existsSync(saved)){samples.push(await state());await delay(200)}})(),60000);
    const checkpoint=decoded(JSON.parse(readFileSync(saved)));put(host+'-'+name+'-checkpoint.json',checkpoint);
    const flow=find(checkpoint,v=>v.definition?.version==='native-game-flow/1');assert.deepEqual(flow.values,{coins:19,stage:2});
    assert.equal(checkpoint.payload.sceneId,'fixture:recovered');assert.equal(checkpoint.payload.sceneKey,'fixture:recovered');
    const character=find(checkpoint,v=>Object.hasOwn(v,'clip')&&Object.hasOwn(v,'changes')&&Object.hasOwn(v,'hideHeld'));
    assert(character);assert.equal(character.clip,1);assert.equal(character.changes,1);assert.equal(character.hidden,false);
    if(reopen){assert.equal(character.clip,savedCharacter.clip);assert.equal(character.changes,savedCharacter.changes);}else savedCharacter=character;
    const hud=find(checkpoint,v=>v.schemaVersion==='native-ui-state/1');assert.equal(hud.text,'Saved coins 19');
    if(service)await service.execute('player.preview.pause',{});else await client.request('pause');const tick=(await state()).tick;await delay(180);assert.equal((await state()).tick,tick);
    put('active.json',{host,name,tick,stage:'paused-restored',pid:child?.pid});const hold=Number(process.env.N14_VISUAL_HOLD_MS??700);assert(hold>=700&&hold<=30000);await delay(hold);
    if(service){await service.execute('player.preview.step',{});await service.execute('player.preview.resume',{});const r=await service.execute('player.preview.stop',{});assert(r.processRetired&&!r.forced);}else{await client.request('step');await client.request('resume');await client.request('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
    const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));
    assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));
    const ui=report.nativeUiRetirement;assert.equal(ui.status,'completed');assert.equal(ui.before.retained.find(n=>n.id==='hud').text,'Saved coins 19');assert(ui.after.closed);assert.equal(ui.after.glyphResidency.entries,0);
    const row={host,name,status:'PASS',frames:report.framesPresented,tick,retirement:report.retirement,font:ui.before.fontSet,character,flow,hud,saveHash:sha(saved),samples,observation:join(observation,reports[0])};rows.push(row);put('partial.json',rows);console.log('PASS',host,name);
   }finally{if(previous===undefined)delete process.env.AIGAME_NATIVE_INPUT_REPLAY;else process.env.AIGAME_NATIVE_INPUT_REPLAY=previous;await service?.dispose();await worker?.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit)}writeFileSync(join(observation,'stderr.log'),stderr);writeFileSync(join(observation,'stdout.log'),stdout);writeFileSync(join(observation,'samples.json'),JSON.stringify(samples));}
  }
 }
 for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
 put('result.json',{status:'PASS',target:process.platform,binding:bindingArg,source:sourceArg,rows,scope:'Functional same-source full-resource ordinary windows and new-process restore. Semantic input, not physical-device/performance qualification.'});console.log(JSON.stringify({out,status:'PASS',cases:rows.length}));
}catch(error){put('failure.json',{status:'FAIL',rows,error:String(error),stack:error.stack});throw error;}
