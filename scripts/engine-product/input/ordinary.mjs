// Actual ordinary release Host and Studio service. Synthetic text events are
// labeled separately from real OS windows, clipboard, focus, resize and retirement.
import assert from 'node:assert/strict';
import {fontFixture} from '../fonts/fixture.mjs';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {composeProject} from '../../../studio/project/template-composer.ts';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
const [bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');
for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N12',`input-ordinary-${attempt}`);mkdirSync(out);
const write=(name,v)=>writeFileSync(join(out,name),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const hostInventory=()=>{const r=spawnSync('python',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
const query="@((Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('ai-game-player.exe','candidate-player.exe','player.exe','cargo.exe','rustc.exe','rust-lld.exe') }) | Select-Object ProcessId,Name) | ConvertTo-Json -Compress";
const processInventory=()=>{const r=spawnSync('powershell',['-NoProfile','-NonInteractive','-Command',query],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout.trim()?JSON.parse(r.stdout):[]};
const preflight=processInventory();write('preflight.json',preflight);assert.deepEqual(preflight,[],'Other native/build process active; no process was stopped');
const hostBefore=hostInventory();write('host-inputs.json',hostBefore);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=30000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(t)}};
const results=[];
// Clipboard snapshot stays in this helper's memory, never in logs or artifacts.
const clipCode=`$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
$old = [System.Windows.Forms.Clipboard]::GetDataObject()
$copy = New-Object System.Windows.Forms.DataObject
if ($null -ne $old) { foreach ($format in $old.GetFormats($false)) { $value = $old.GetData($format,$false); if ($null -eq $value) {throw 'Clipboard format cannot be backed up'}; $copy.SetData($format,$false,$value) } }
[Console]::Out.WriteLine('READY')
$null = [Console]::In.ReadLine()
if ($null -eq $old) {[System.Windows.Forms.Clipboard]::Clear()} else {[System.Windows.Forms.Clipboard]::SetDataObject($copy,$true)}
[Console]::Out.WriteLine('RESTORED')`;
let clip;
try {
 clip=spawn('powershell',['-NoProfile','-STA','-EncodedCommand',Buffer.from(clipCode,'utf16le').toString('base64')],{windowsHide:true,stdio:['pipe','pipe','pipe']});
 let clipLog='';clip.stdout.on('data',b=>{clipLog+=b});let clipError='';clip.stderr.on('data',b=>{clipError+=b});
 const clipExit=new Promise(r=>clip.once('close',code=>r(code)));
 await bounded((async()=>{while(!clipLog.includes('READY')){assert.equal(clip.exitCode,null,clipError);await delay(50)}})());
 for(const mode of ['player','studio']) {
  const folder=join(out,mode);mkdirSync(folder);const root=join(folder,'project');mkdirSync(root);
  const fixture=fontFixture(root);
  fixture.doc.nodes[0].kind='button';fixture.doc.nodes[1].kind='button';
  fixture.catalog.documents[0].bindings=[{node:'text-0',action:'input:primary-action'},{node:'text-1',action:'input:primary-action'}];
  writeFileSync(join(root,'ui/main.json'),JSON.stringify(fixture.doc));writeFileSync(join(root,'ui/catalog.json'),JSON.stringify(fixture.catalog));
  const mappings=JSON.parse(readFileSync(join(root,'input/actions.json'),'utf8'));
  mappings.actions.find(a=>a.id==='input:move-left').bindings.push('GamepadLeftX','GamepadWest','TouchContact');
  writeFileSync(join(root,'input/actions.json'),JSON.stringify(mappings));
  const manifestPath=join(root,'scripts/runtime.json'),manifest=JSON.parse(readFileSync(manifestPath,'utf8'));manifest.capabilities.features.push({id:'platform:gamepad-input',contract:1,fallback:'reject'},{id:'platform:touch-input',contract:1,fallback:'reject'});writeFileSync(manifestPath,JSON.stringify(manifest));
  const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
  let service,child,client,worker,exit,stderr='',ready,rpc,retired=false;
  const evidence=[];const record=(name,value)=>evidence.push({name,value});
  try {
   if(mode==='studio') {
    service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,windowCount:2});
    ready=await bounded(service.execute('player.preview.start',{quality:'high'}),120000);assert.equal(ready.status,'running');
    rpc=(window,command)=>service.window({version:'window-control/1',window,command});
   } else {
    const scratch=join(folder,'stage');mkdirSync(scratch);
    await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable:exe,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),90000);
    const packagePath=join(scratch,'player.json');await prepareNativeTextures(exe,packagePath);
    const owner='preview:n12-windows';child=spawn(exe,['--package',packagePath,'--window-count','2','--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,'saves')],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
    child.stderr.on('data',b=>{stderr+=b;assert(stderr.length<16*1024*1024)});
    exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);ready=await bounded(client.ready,90000);
    rpc=async(window,command)=>(await client.request('window',{version:'window-control/1',window,command})).state.window;
   }
   const until=async(f)=>bounded((async()=>{for(;;){const r=await f();if(r)return r;await delay(80)}})(),20000);
   const list=await until(async()=>{const r=await rpc(0,{kind:'list'});return r.windows.length===2&&r.windows.every(w=>w.tick>=3&&w.renderer)?r:null});
   const [a,b]=list.windows.map(w=>w.display.id);assert.notEqual(a,b);assert.notEqual(list.windows[0].session,list.windows[1].session);assert.notEqual(list.windows[0].view,list.windows[1].view);record('independent-sessions-and-views',list);
   await assert.rejects(()=>rpc(999999,{kind:'state'}),e=>e.code==='WINDOW_ID_UNKNOWN');
   await rpc(a,{kind:'resize',size:[900,600]});await rpc(b,{kind:'resize',size:[720,480]});
   const sizes=await until(async()=>{const x=await rpc(a,{kind:'state'}),y=await rpc(b,{kind:'state'});return x.display.size[0]===900&&y.display.size[0]===720?[x,y]:null});
   assert(sizes.every(s=>s.display.generation>1 && s.display.scale>0));assert.deepEqual(sizes[0].monitors,sizes[1].monitors);record('actual-independent-window-resize-dpi-generation',sizes);
   const focus=async(id)=>{await rpc(id,{kind:'text-focus',rect:[20,30,180,24]});await delay(200);return rpc(id,{kind:'state'})};
   const text=(id,phase,value='',range=null)=>rpc(id,{kind:'text',phase,text:value,range});
   await focus(a);await text(a,'enabled');let s=await text(a,'preedit','中文',[0,6]);assert.equal(s.text.text,'');assert.equal(s.text.preedit,'中文');record('injected-chinese-preedit',s);
   await focus(b);const blur=await until(async()=>{const r=await rpc(a,{kind:'state'});return !r.text.focused?r:null});assert.equal(blur.text.preedit,'');
   s=await text(a,'commit','旧');assert.equal(s.text.text,'');record('actual-focus-switch-rejects-late-composition',s);
   await text(b,'enabled');await text(b,'preedit','取消',[0,6]);s=await text(b,'disabled');assert.equal(s.text.text,'');assert.equal(s.text.preedit,'');
   await focus(a);await text(a,'enabled');await assert.rejects(()=>text(a,'preedit','中',[1,3]),e=>e.code==='TEXT_COMPOSITION_BOUNDARY');
   s=await text(a,'commit','中文');assert.equal(s.text.text,'中文');await rpc(a,{kind:'select',start:0,end:6});await rpc(a,{kind:'copy'});
   await focus(b);s=await rpc(b,{kind:'paste'});assert.equal(s.text.text,'中文');record('native-clipboard-roundtrip',s);
   s=await rpc(b,{kind:'capture',mode:'confined'});assert(s.text.captured);s=await rpc(b,{kind:'text-blur'});assert(!s.text.captured);assert.equal(s.text.preedit,'');record('native-capture-released-on-blur',s);
   await focus(b);await text(b,'enabled');await text(b,'preedit','挂起',[0,6]);s=await rpc(b,{kind:'lifecycle',event:'suspend'});assert(s.paused);assert.equal(s.text.preedit,'');assert(!s.text.focused);
   const suspended=s.tick;await text(b,'commit','旧');await delay(150);s=await rpc(b,{kind:'state'});assert.equal(s.text.text,'中文');assert(s.tick<=suspended+1);
   await rpc(b,{kind:'lifecycle',event:'resume'});s=await until(async()=>{const r=await rpc(b,{kind:'state'});return r.tick>suspended+1?r:null});assert(!s.paused);assert(!s.text.focused);record('suspend-resume-without-stale-input',s);
   const control=op=>service?service.execute('player.preview.'+op,{}):client.request(op);
   await rpc(a,{kind:'lifecycle',event:'suspend'});
   await assert.rejects(()=>control('resume'),e=>e.code==='APPLICATION_SUSPENDED');
   await control('pause');await rpc(a,{kind:'lifecycle',event:'resume'});s=await rpc(a,{kind:'state'});assert(s.paused);
   const manualTick=s.tick;await control('resume');s=await until(async()=>{const r=await rpc(a,{kind:'state'});return r.tick>manualTick?r:null});assert(!s.paused);record('manual-pause-intent-survives-suspend-and-rejects-early-resume',s);
   await focus(b);await rpc(b,{kind:'text-blur'});
   const native=await rpc(b,{kind:'input-devices'});assert.equal(native.backend,'xinput');assert(Array.isArray(native.devices));assert.equal(native.activeRumbles,0);record('real-native-device-enumeration',native);
   await assert.rejects(()=>rpc(b,{kind:'input-rumble',request:{device:{id:999,generation:1},low:0.2,high:0.2,milliseconds:20}}),e=>e.code==='PLATFORM_INPUT_Unavailable');
   await assert.rejects(()=>rpc(b,{kind:'virtual-keyboard',visible:true}),e=>e.code==='PLATFORM_INPUT_Unsupported');record('real-port-unavailable-and-unsupported',{missingGamepad:'Unavailable',virtualKeyboard:'Unsupported',physicalGamepad:'NOT_RUN',physicalTouch:'NOT_RUN',physicalRumble:'NOT_RUN'});
   await assert.rejects(()=>rpc(b,{kind:'input-inject-pad',event:{kind:'Connected',device:{id:1,generation:1}}}),e=>e.code==='INPUT_DIAGNOSTIC_DEVICE_ID');
   const device={id:4294967297,generation:1};const pad=event=>rpc(b,{kind:'input-inject-pad',event:{device,...event}});
   const button=(button,pressed)=>pad({kind:'Button',button,pressed});
   await pad({kind:'Connected'});await button('Down',true);await button('Down',false);
   s=await until(async()=>{const r=await rpc(b,{kind:'state'});return r.ui?.focus==='text-0'?r:null});
   await button('Down',true);await button('Down',false);
   s=await until(async()=>{const r=await rpc(b,{kind:'state'});return r.ui?.focus==='text-1'?r:null});
   const activated=s.ui.activated;await button('South',true);s=await button('South',false);assert.equal(s.ui.activated,activated+1);record('synthetic-gamepad-visible-ui-navigation',s);
   await rpc(b,{kind:'input-record-start'});
   s=await pad({kind:'Axis',axis:'LeftX',value:1});assert.equal(s.input.held,1);assert.equal(s.input.lastReceipt.value,1);
   const sequence=s.input.lastReceipt.sequence;s=await pad({kind:'Axis',axis:'LeftX',value:1});assert.equal(s.input.lastReceipt.sequence,sequence);
   await delay(100);s=await pad({kind:'Axis',axis:'LeftX',value:0});assert.equal(s.input.held,0);
   const recorded=await rpc(b,{kind:'input-record-stop'});assert.equal(recorded.tape.mappingRevision,1);assert.equal(recorded.tape.entries.length,2);assert(!recorded.tape.truncated);assert.equal(recorded.tape.entries[1].value,0);record('semantic-recording-and-duplicate-filter',recorded);
   await rpc(b,{kind:'input-replay',tape:recorded.tape});s=await until(async()=>{const r=await rpc(b,{kind:'state'});return r.input.replayRemaining===0&&r.input.held===0?r:null});record('semantic-replay-release',s);
   await assert.rejects(()=>rpc(b,{kind:'input-replay',tape:{...recorded.tape,mappingIdentity:'wrong'}}),e=>e.code==='INPUT_REPLAY_CONTRACT');
   s=await button('West',true);assert.equal(s.input.held,1);await focus(a);
   s=await until(async()=>{const r=await rpc(b,{kind:'state'});return !r.osFocused&&r.input.held===0?r:null});assert.equal(s.input.lastReceipt.value,1);record('actual-focus-change-clears-synthetic-device-hold',s);
   await focus(b);await rpc(b,{kind:'text-blur'});await button('West',false);
   s=await rpc(b,{kind:'input-rebind',revision:1,bindings:[['input:move-left',['KeyA','GamepadWest','GamepadLeftX','TouchContact']]]});assert.equal(s.input.mappingRevision,2);assert.equal(s.input.held,0);
   await assert.rejects(()=>rpc(b,{kind:'input-rebind',revision:1,bindings:[]}),e=>e.code==='INPUT_MAPPING_STALE');
   await assert.rejects(()=>rpc(b,{kind:'input-rebind',revision:2,bindings:[['missing',['GamepadWest']]]}),e=>e.code==='INPUT_MAPPING_INVALID');
   await assert.rejects(()=>rpc(b,{kind:'input-replay',tape:recorded.tape}),e=>e.code==='INPUT_REPLAY_CONTRACT');record('rebind-cas-and-stale-recording-rejection',s);
   await button('West',true);s=await pad({kind:'Removed'});assert.equal(s.input.held,0);
   await assert.rejects(()=>button('West',true),e=>e.code==='INPUT_DEVICE_STALE');record('synthetic-unplug-releases-and-rejects-stale-device',s);
   const scale=s.display.scale,touch=(contact,phase,position)=>rpc(b,{kind:'input-inject-touch',event:{device:{id:4294967298,generation:1},contact,phase,position}});
   const previousActivation=s.ui.activated;
   await touch(1,'Start',[40*scale,40*scale]);s=await touch(2,'Start',[8*scale,8*scale]);assert.equal(s.input.contacts,2);
   await touch(1,'Cancel',[40*scale,40*scale]);s=await touch(2,'Cancel',[8*scale,8*scale]);assert.equal(s.input.contacts,0);assert.equal(s.input.held,0);assert.equal(s.ui.activated,previousActivation);record('synthetic-multitouch-cancel-no-activation',s);
   await touch(3,'Start',[8*scale,8*scale]);s=await rpc(b,{kind:'lifecycle',event:'suspend'});assert.equal(s.input.contacts,0);assert.equal(s.input.held,0);
   s=await rpc(b,{kind:'input-devices'});assert.equal(s.activeRumbles,0);assert.equal(s.stopErrors,0);record('suspend-clears-input-real-output-owner-idle',s);await rpc(b,{kind:'lifecycle',event:'resume'});
   const closeId=mode==='player'?a:b,liveId=mode==='player'?b:a;
   const before=await rpc(liveId,{kind:'state'});await rpc(closeId,{kind:'close'});
   const one=await until(async()=>{const r=await rpc(0,{kind:'list'});return r.windows.length===1?r:null});assert.equal(one.windows[0].display.id,liveId);
   s=await until(async()=>{const r=await rpc(liveId,{kind:'state'});return r.tick>before.tick+2?r:null});assert(s.worker&&s.renderer);record('close-one-keeps-other-session-running',s);
   await assert.rejects(()=>rpc(closeId,{kind:'state'}),e=>e.code==='WINDOW_ID_UNKNOWN');
   if(service){const stopped=await service.execute('player.preview.stop',{});assert.equal(stopped.status,'stopped');assert(stopped.processRetired);assert(!stopped.forced);record('retirement',stopped);retired=true;}
   else {const closed=await client.request('close');const terminal=await bounded(exit,15000);assert.deepEqual(terminal,{code:0,signal:null});record('retirement',{closed,terminal});retired=true;}
   results.push({mode,status:'PASS',retired,evidence});write(mode+'.json',results.at(-1));console.log('PASS',mode,evidence.length,'window scenarios');
  } finally {
   if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit,15000)}
   writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});writeFileSync(join(folder,'partial.json'),JSON.stringify(evidence,null,2),{flag:'wx'});
  }
 }
 clip.stdin.end('restore\n');assert.equal(await bounded(clipExit,10000),0,clipError);assert(clipLog.includes('RESTORED'));clip=null;
 const postflight=processInventory();write('postflight.json',postflight);assert.deepEqual(postflight,[]);
 assert.equal(sha(exe),binding.sha256);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);assert.deepEqual(hostInventory(),hostBefore);
 write('result.json',{status:'PASS',binding:bindingArg,binarySha256:binding.sha256,scriptSha256:sha(new URL(import.meta.url)),sourcesUnchanged:true,cases:results,clipboardRestored:true,physicalDeviceQualification:{gamepad:'NOT_RUN',touch:'NOT_RUN',rumble:'NOT_RUN',virtualKeyboard:'UNSUPPORTED'},scope:'Native XInput enumeration and OS focus are real; connection/axis/button/touch injection is explicitly synthetic. Actual ordinary release Player and Studio NativePreviewService; two native windows, independent sessions/views, native focus/resize/clipboard/capture and teardown. IME input is explicit synthetic-event injection, distinct-DPI hit tests are Rust contract tests. Physical IME, mixed-monitor DPI, target matrix, performance and devices remain NOT_QUALIFIED.'});
} catch(e){write('failure.json',{status:'FAIL',error:String(e),stack:e.stack,completed:results});throw e;}
finally{if(clip){clip.stdin.end('restore\n');await delay(500);}}
