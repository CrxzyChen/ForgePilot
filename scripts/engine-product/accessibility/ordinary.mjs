import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync,chmodSync,statSync,readlinkSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {fixture} from './fixture.mjs';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
const [bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
if(process.platform!=='win32')chmodSync(exe,statSync(exe).mode|0o100);
const out=resolve('artifacts/engine-product/N13',`accessibility-ordinary-${attempt}`);mkdirSync(out);const write=(n,v)=>writeFileSync(join(out,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const inventory=()=>{const r=spawnSync(process.platform==='win32'?'python':'python3',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
const before=inventory();write('host-inputs.json',before);assert.deepEqual(currentNativeProcesses(),[]);
const delay=ms=>new Promise(r=>setTimeout(r,ms));const bounded=async(p,ms=30000)=>{let t;try{return await Promise.race([p,new Promise((_,r)=>{t=setTimeout(()=>r(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(t)}};
const until=f=>bounded((async()=>{for(;;){const r=await f();if(r)return r;await delay(40)}})());const cases=[];
try{for(const mode of ['player','studio']){
 const folder=join(out,mode),root=join(folder,'project'),observation=join(folder,'observation');mkdirSync(folder);mkdirSync(root);mkdirSync(observation);fixture(root);
 const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');let service,worker,child,client,exit,stderr='',evidence={mode};
 try{
  let rpc,control,windowId=0;
  if(mode==='studio'){
   service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
   assert.equal((await bounded(service.execute('player.preview.start',{quality:'high'}),120000)).status,'running');rpc=command=>service.window({version:'window-control/1',window:windowId,command});control=operation=>service.execute('player.preview.'+operation,{});
  }else{
   const stage=join(folder,'stage');mkdirSync(stage);
   await bounded(new Promise((ok,fail)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch:stage,executable:exe,uiFontPath}});worker.once('message',m=>m.error?fail(Error(JSON.stringify(m.error))):ok(m));worker.once('error',fail)}),90000);
   const packagePath=join(stage,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:accessibility';
   child=spawn(exe,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:stage,windowsHide:true,stdio:['pipe','pipe','pipe']});
   child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);rpc=async command=>(await client.request('window',{version:'window-control/1',window:windowId,command})).state.window;control=operation=>client.request(operation);
  }
  const listed=await until(async()=>{const s=await rpc({kind:'list'});return s.windows.length===1&&s.windows[0].tick>=10?s:null});windowId=listed.windows[0].display.id;
  let state=await until(async()=>{const s=await rpc({kind:'state'});return s.tick>=10&&s.accessibility?.bridge?.nodes>4?s:null});assert.equal(state.accessibility.error,null);evidence.initial=state;
  state=await rpc({kind:'accessibility-language',language:'zh-CN'});assert.equal(state.accessibility.language,'zh-CN');assert.equal(state.accessibility.languageFallback,false);
  state=await rpc({kind:'accessibility-language',language:'zz-unknown'});assert.equal(state.accessibility.language,'und');assert.equal(state.accessibility.languageFallback,true);evidence.language=state.accessibility;
  await assert.rejects(()=>rpc({kind:'accessibility-language',language:'x'.repeat(65)}),e=>e.code==='ACCESSIBILITY_LANGUAGE_LIMIT');
  if(process.platform==='win32'){
   const processes=[].concat(currentNativeProcesses());assert.equal(processes.length,1);const pid=processes[0].ProcessId;
   let serial=0;
   const uia=async(operation='tree',label='')=>{
    const name=String(++serial).padStart(3,'0'),request=join(folder,'sky-request-'+name+'.json'),reply=join(folder,'sky-reply-'+name+'.json');
    writeFileSync(request,JSON.stringify({pid,operation,label,reply}));
    await bounded((async()=>{while(!existsSync(reply))await delay(100)})(),300000);
    const result=JSON.parse(readFileSync(reply));assert.equal(result.status,'PASS');assert.equal(typeof result.tree,'string');return result;
   };
   evidence.nativeTree=await uia();assert(evidence.nativeTree.tree.includes('Start 开始'));assert(evidence.nativeTree.tree.includes('中文 العربية עברית'));assert(!evidence.nativeTree.tree.includes('List item 9'));assert(evidence.nativeTree.tree.includes('Disabled'));
   await uia('focus','Start 开始');await until(async()=>{const s=await rpc({kind:'state'});return s.ui.focus==='start'?s:null});
   await uia('tab');await until(async()=>{const s=await rpc({kind:'state'});return s.ui.focus==='row-0'?s:null});
   for(let i=1;i<10;i++){await uia('tab');await until(async()=>{const s=await rpc({kind:'state'});return s.ui.focus==='row-'+i?s:null});}
   evidence.scrolled=await uia();assert(evidence.scrolled.tree.includes('List item 9'));assert(!evidence.scrolled.tree.includes('List item 0'));
   const activated=(await rpc({kind:'state'})).ui.activated;await uia('invoke','List item 9');await until(async()=>{const s=await rpc({kind:'state'});return s.ui.activated>activated?s:null});
   evidence.nativeActions='PASS_SYSTEM_TREE_AND_SKY_INPUT';
   await rpc({kind:'text-focus',rect:[25,400,200,24]});await rpc({kind:'text',phase:'enabled',text:'',range:null});await rpc({kind:'text',phase:'commit',text:'中文 input',range:null});await delay(150);
   evidence.text=await uia();assert(evidence.text.tree.includes('中文 input'));assert((await rpc({kind:'state'})).text.focused);
   const textBefore=(await rpc({kind:'state'})).text;
   evidence.textContract=await uia('text-contract','Text input');assert.equal(evidence.textContract.readOnly,true);assert.equal(evidence.textContract.writeRejected,true);
   assert.deepEqual((await rpc({kind:'state'})).text,textBefore);
  }else if(process.platform==='linux'){
   const processes=readdirSync('/proc').filter(n=>/^\d+$/.test(n)).filter(n=>{try{return readlinkSync('/proc/'+n+'/exe')===exe}catch{return false}});assert.equal(processes.length,1);const pid=Number(processes[0]);
   const atspi=(op='tree',label='')=>{const r=spawnSync('/usr/bin/python3',['scripts/engine-product/accessibility/atspi.py',String(pid),op,label],{encoding:'utf8',timeout:20000});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
   evidence.nativeTree=atspi();assert(evidence.nativeTree.tree.includes('Start 开始'));assert(evidence.nativeTree.tree.includes('中文 العربية עברית'));assert(!evidence.nativeTree.tree.includes('List item 9'));
   atspi('focus','Start 开始');await until(async()=>{const s=await rpc({kind:'state'});return s.ui.focus==='start'?s:null});
   const activated=(await rpc({kind:'state'})).ui.activated;atspi('invoke','Start 开始');await until(async()=>{const s=await rpc({kind:'state'});return s.ui.activated>activated?s:null});
   await rpc({kind:'text-focus',rect:[25,400,200,24]});await rpc({kind:'text',phase:'enabled',text:'',range:null});await rpc({kind:'text',phase:'commit',text:'中文 input',range:null});await delay(150);evidence.text=atspi();assert(evidence.text.tree.includes('中文 input'));evidence.nativeActions='PASS_ATSPI_FOCUS_AND_ACTION';
   const textBefore=(await rpc({kind:'state'})).text;
   evidence.textContract=atspi('text-contract','Text input').textContract;assert.equal(evidence.textContract.readOnly,true);
   assert.deepEqual((await rpc({kind:'state'})).text,textBefore);
  }else{evidence.nativeActions='NOT_RUN';await rpc({kind:'text-focus',rect:[25,400,200,24]});await rpc({kind:'text',phase:'enabled',text:'',range:null});await rpc({kind:'text',phase:'commit',text:'中文 input',range:null});state=await rpc({kind:'state'});assert.equal(state.text.text,'中文 input');}
  const editing=await rpc({kind:'text',phase:'commit',text:'!',range:null});assert.equal(editing.text.text,'中文 input!');assert(editing.text.focused);evidence.originalImeEditPreserved=true;
  await control('pause');const tick=(await rpc({kind:'state'})).tick;await delay(100);assert.equal((await rpc({kind:'state'})).tick,tick);evidence.authorityPause=true;
  if(service){const stopped=await control('stop');assert.equal(stopped.status,'stopped');assert(stopped.processRetired&&!stopped.forced);}else{await control('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
  const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));evidence.framesPresented=report.framesPresented;evidence.retired=true;evidence.status='PASS';cases.push(evidence);write(mode+'.json',evidence);console.log('PASS',mode);
 }finally{if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit);}writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});writeFileSync(join(folder,'partial.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});}
}
 assert.deepEqual(currentNativeProcesses(),[]);assert.deepEqual(inventory(),before);for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
 write('result.json',{status:'PASS',binarySha256:binding.sha256,sourcesUnchanged:true,cases,scope:'Desktop ordinary Player/NativePreviewService; actual Windows system tree and Sky input only where explicitly recorded; OS action callback coverage separately labeled. Reader speech, physical assistive devices/languages/performance separate.'});
}catch(e){write('failure.json',{status:'FAIL',error:String(e),stack:e.stack,completed:cases});throw e;}
