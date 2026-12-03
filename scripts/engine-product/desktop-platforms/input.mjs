// Target-neutral input through actual ordinary windows. Injection is not physical IME/touch qualification.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {fontFixture} from '../fonts/fixture.mjs';
import {currentNativeProcesses} from './processes.mjs';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
const [bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const out=resolve('artifacts/engine-product/N12',`desktop-platforms-input-${attempt}`);mkdirSync(out);
const write=(name,value)=>writeFileSync(join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const inventory=()=>{const r=spawnSync(process.platform==='win32'?'python':'python3',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
assert.deepEqual(currentNativeProcesses(),[]);const host=inventory();write('host-inputs.json',host);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=30000)=>{let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT')),ms)})]);}finally{clearTimeout(timer)}};
const until=async f=>bounded((async()=>{for(;;){const v=await f();if(v)return v;await delay(80)}})());
const cases=[];
try {
 for(const mode of ['player','studio']) {
  const folder=join(out,mode),root=join(folder,'project'),observation=join(folder,'observation');mkdirSync(folder);mkdirSync(root);mkdirSync(observation);fontFixture(root);
  const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');let service,child,client,worker,exit,stderr='';const evidence=[];
  try {
   let rpc,windowId=0;
   if(mode==='studio') {
    service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
    assert.equal((await bounded(service.execute('player.preview.start',{quality:'high'}),120000)).status,'running');rpc=command=>service.window({version:'window-control/1',window:windowId,command});
   } else {
    const scratch=join(folder,'stage');mkdirSync(scratch);
    await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable:exe,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),90000);
    const packagePath=join(scratch,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:n12-desktop-input';
    child=spawn(exe,['--package',packagePath,'--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);rpc=async command=>(await client.request('window',{version:'window-control/1',window:windowId,command})).state.window;
   }
   const listed=await until(async()=>{const r=await rpc({kind:'list'});return r.windows.length===1&&r.windows[0].tick>=10&&r.windows[0].renderer?r:null});windowId=listed.windows[0].display.id;
   await rpc({kind:'text-focus',rect:[20,30,180,24]});await until(async()=>{const r=await rpc({kind:'state'});return r.text.focused?r:null});
   const text=(phase,value='',range=null)=>rpc({kind:'text',phase,text:value,range});
   await text('enabled');let s=await text('preedit','中文',[0,6]);assert.equal(s.text.text,'');assert.equal(s.text.preedit,'中文');
   await assert.rejects(()=>text('preedit','中',[1,3]),e=>e.code==='TEXT_COMPOSITION_BOUNDARY');
   s=await text('commit','中文');assert.equal(s.text.text,'中文');evidence.push({name:'injected-unicode-composition-and-boundary-rejection',state:s});
   await text('preedit','挂起',[0,6]);s=await rpc({kind:'lifecycle',event:'suspend'});const tick=s.tick;assert(s.paused);assert.equal(s.text.preedit,'');assert(!s.text.focused);
   await text('commit','旧');await delay(150);s=await rpc({kind:'state'});assert.equal(s.text.text,'中文');assert(s.tick<=tick+1);
   await rpc({kind:'lifecycle',event:'resume'});s=await until(async()=>{const r=await rpc({kind:'state'});return r.tick>tick+1?r:null});assert(!s.text.focused);evidence.push({name:'suspension-clears-composition-and-rejects-late-input',state:s});
   s=await rpc({kind:'input-rebind',revision:1,bindings:[['input:move-left',['TouchContact']]]});assert.equal(s.input.mappingRevision,2);
   await rpc({kind:'input-record-start'});const touch=phase=>rpc({kind:'input-inject-touch',event:{device:{id:4294967298,generation:1},contact:1,phase,position:[5,5]}});
   s=await touch('Start');assert.equal(s.input.contacts,1);assert.equal(s.input.held,1);assert(s.input.lastReceipt.accepted);
   await delay(120);s=await touch('Cancel');assert.equal(s.input.contacts,0);assert.equal(s.input.held,0);
   const recorded=await rpc({kind:'input-record-stop'});assert.equal(recorded.tape.entries.length,2);assert.equal(recorded.tape.entries[1].value,0);
   await rpc({kind:'input-replay',tape:recorded.tape});s=await until(async()=>{const r=await rpc({kind:'state'});return r.input.replayRemaining===0&&r.input.held===0?r:null});
   await assert.rejects(()=>rpc({kind:'input-replay',tape:{...recorded.tape,mappingIdentity:'wrong'}}),e=>e.code==='INPUT_REPLAY_CONTRACT');evidence.push({name:'injected-touch-semantic-record-replay-and-contract-rejection',recorded,state:s});
   if(service){const r=await service.execute('player.preview.stop',{});assert.equal(r.status,'stopped');assert(r.processRetired&&!r.forced);}else{await client.request('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
   const files=readdirSync(observation).filter(name=>name.endsWith('.json'));assert.equal(files.length,1);const report=JSON.parse(readFileSync(join(observation,files[0])));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));assert(report.inputAudit.applied>0);
   cases.push({mode,status:'PASS',evidence,frames:report.framesPresented,inputAudit:report.inputAudit,report:join(observation,files[0])});write(mode+'.json',cases.at(-1));console.log('PASS',mode,'target Unicode/composition, semantic input/replay, suspend and retirement');
  } finally {if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit)}writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});writeFileSync(join(folder,'partial.json'),JSON.stringify(evidence,null,2),{flag:'wx'});}
 }
 assert.deepEqual(currentNativeProcesses(),[]);assert.deepEqual(inventory(),host);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);assert.equal(sha(exe),binding.sha256);
 write('result.json',{status:'PASS',binding:bindingArg,binarySha256:binding.sha256,sourcesUnchanged:true,scriptSha256:sha(new URL(import.meta.url)),cases,scope:'Actual ordinary release Player and Studio windows, explicitly injected Unicode/IME and touch-to-semantic input through existing ports, replay, lifecycle and graceful retirement. OS focus is recorded, not assumed: window managers can reject focus requests. No physical input/focus, device, clipboard, gamepad or performance qualification.'});
} catch(error){write('failure.json',{status:'FAIL',error:String(error),stack:error.stack,cases});throw error;}
