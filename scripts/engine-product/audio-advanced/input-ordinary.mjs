// Explicitly authorized, counters-only capture on the real ordinary Host path.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {audioAdvancedFixture} from './fixture.mjs';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
const [bindingArg,attempt,allow]=process.argv.slice(2);
assert.equal(allow,'--allow-microphone','Explicit host authorization required.');
const binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const harness=sha(new URL(import.meta.url));
assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');
for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N13',`input-close-ordinary-${attempt}`);mkdirSync(out);
const write=(n,v)=>writeFileSync(join(out,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const ledger=resolve('artifacts/engine-product/N13/input-close-consent-budget-01.json');
assert(!existsSync(ledger),'This target has already allocated this round of microphone consent; do not repeat capture.');
let allocated=0;const rows=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=30000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(timer)}};
const inventory=()=>{const x=spawnSync(process.platform==='win32'?'python':'python3',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(x.status,0);return JSON.parse(x.stdout)};
const before=inventory();write('host-inputs.json',before);write('preflight.json',currentNativeProcesses());assert.deepEqual(currentNativeProcesses(),[]);
try {
 for(const consent of [false,true])for(const mode of ['player','studio']){
  const budget=mode==='player'?1200:800;
  const name=mode+(consent?'-capture':'-denied'),folder=join(out,name),parent=join(folder,'project'),observation=join(folder,'observation');mkdirSync(folder);mkdirSync(parent);mkdirSync(observation);
  const fixture=audioAdvancedFixture(parent),root=fixture.root,uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
  let service,worker,child,client,exit,stderr='',terminal;const evidence={name,consent,hardDeadlineMs:consent?budget:0};
  try {
   let state,control,input;
   if(mode==='studio'){
    service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,...(consent?{microphoneConsentMs:budget}:{}),observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
    assert.equal((await bounded(service.execute('player.preview.start',{quality:'high'}),120000)).status,'running');
    state=()=>service.execute('player.preview.status',{});control=op=>service.execute('player.preview.'+op,{});input=r=>service.audioInput(r);
   } else {
    const stage=join(folder,'stage');mkdirSync(stage);
    await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch:stage,executable:exe,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),90000);
    const packagePath=join(stage,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:input-close-'+name;
    child=spawn(exe,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,...(consent?['--allow-microphone-ms',String(budget)]:[]),'--save-root',join(folder,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:stage,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);
    state=async()=>(await client.request('read-state')).state;control=op=>client.request(op);input=async r=>(await client.audioInput(r)).state.audioInput;
   }
   const command=(kind,fields={})=>input({version:'audio-input-control/1',command:{kind,...fields}});
   await bounded((async()=>{while((await state()).tick<20)await delay(30)})());
   if(!consent){
    for(const kind of ['inventory','start'])await assert.rejects(()=>command(kind,kind==='start'?{endpoint:'default'}:{}),e=>e.code==='NATIVE_AUDIO_INPUT_PERMISSION_DENIED');
    evidence.denial=await command('status');assert.equal(evidence.denial.frames,0);assert.equal(evidence.denial.generation,0);assert.equal(evidence.denial.active,false);
   }else{
    if(mode==='studio'){
     // Reach the ordinary save/load boundary before acquiring any microphone frames.
     await bounded((async()=>{for(;;){const s=await state();if(s.tick>=560&&s.tick<590)break;await delay(15)}})());
    }
    await control('pause');
    if(mode==='studio'){while((await state()).tick<599)await control('step');assert.equal((await state()).tick,599);assert(existsSync(join(root,'.aigame/local/native-preview-saves/audio-routing.json')));}
    evidence.endpoints=await command('inventory');const again=await command('inventory');assert.deepEqual(again.endpoints,evidence.endpoints.endpoints);
    const defaults=again.endpoints.filter(e=>e.default&&e.available);assert.equal(defaults.length,1);evidence.defaultEndpoint=defaults[0];
    allocated+=budget;assert(allocated<=2000);writeFileSync(ledger,JSON.stringify({round:'N13-07-input-close-01',allocatedDeadlineMs:allocated,maximumMs:2000,pcmStored:false,attempt,sourceBinding:bindingArg})+'\n');
    evidence.started=await command('start',{endpoint:'default'});assert.equal(evidence.started.active,true);
    await delay(120);evidence.captured=await command('status');assert(evidence.captured.frames>0,JSON.stringify(evidence.captured));
    if(process.platform==='darwin'){assert.equal(evidence.started.channels,6);assert.equal(evidence.started.sampleRate,16000);}
    if(mode==='player'){
     evidence.finished=await command('finish');assert.equal(evidence.finished.status,'finished');assert(evidence.finished.frames>0);assert.equal(evidence.finished.active,false);
     evidence.restarted=await command('start',{endpoint:defaults[0].key});await delay(80);
     evidence.switched=await command('start',{endpoint:defaults[0].key});assert(evidence.switched.generation>evidence.restarted.generation);await delay(80);
     evidence.beforeExit=await command('status');assert(evidence.beforeExit.active&&evidence.beforeExit.frames>0);
    }else{
     await control('resume');
     await bounded((async()=>{for(;;){evidence.replacement=await command('status');if(!evidence.replacement.active)break;await delay(10)}})(),3000);
     assert.equal(evidence.replacement.status,'scene-replaced');assert(evidence.replacement.frames>0);assert.equal(evidence.replacement.error,null);
     await assert.rejects(()=>command('start',{endpoint:'default'}),e=>e.code==='NATIVE_AUDIO_INPUT_PERMISSION_DENIED');
     evidence.afterLoad=await state();assert(evidence.afterLoad.tick<599);await delay(100);assert((await state()).tick>evidence.afterLoad.tick);
    }
   }
   if(service){const stopped=await control('stop');assert.equal(stopped.status,'stopped');assert(stopped.processRetired&&!stopped.forced);terminal=stopped.terminal;}
   else {terminal=(await client.request('close')).state;assert.deepEqual(await bounded(exit),{code:0,signal:null});}
   evidence.terminal=terminal;
   if(consent){assert.equal(terminal.audioInput.active,false);assert.equal(terminal.audioInput.status,mode==='player'?'scene-exit':'scene-replaced');assert(terminal.audioInput.frames>0);assert.equal(terminal.audioInput.error,null);}
   else assert(!('audioInput' in terminal));
   const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));
   evidence.framesPresented=report.framesPresented;evidence.pcmRetained=false;evidence.status='PASS';rows.push(evidence);write(name+'.json',evidence);console.log('PASS',name);
  }finally{if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit);}writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});writeFileSync(join(folder,'partial.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});}
 }
 assert.equal(allocated,2000);assert.deepEqual(currentNativeProcesses(),[]);assert.deepEqual(inventory(),before);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);assert.equal(sha(exe),binding.sha256);
 assert.equal(sha(new URL(import.meta.url)),harness);
 write('result.json',{status:'PASS',scriptSha256:harness,binding:bindingArg,binarySha256:binding.sha256,sourceUnchanged:true,cases:rows,maximumCaptureMs:allocated,pcmRetained:false,scope:'Actual ordinary native Player and Studio NativePreviewService. Explicit denied authority; default identity; finish/reopen/same-endpoint switch; scene exit and actual save/load retirement. No PCM file/upload, listening, physical switching matrix or performance qualification.'});
}catch(e){write('failure.json',{status:'FAIL',error:String(e),stack:e.stack,allocatedDeadlineMs:allocated,completed:rows});throw e;}
