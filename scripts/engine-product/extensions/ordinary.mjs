import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,chmodSync,statSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {importedFixture} from './fixture.mjs';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
const[bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');assert.equal(sha(exe),binding.sha256);assert.equal(binding.buildProfile,'release');for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
if(process.platform!=='win32')chmodSync(exe,statSync(exe).mode|0o100);
const out=resolve('artifacts/engine-product/N13',`extensions-ordinary-${attempt}`);mkdirSync(out);const write=(n,v)=>writeFileSync(join(out,n),JSON.stringify(v,null,2)+'\n',{flag:'wx'});
const inventory=()=>{const r=spawnSync(process.platform==='win32'?'python':'python3',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
const before=inventory();write('host-inputs.json',before);assert.deepEqual(currentNativeProcesses(),[]);
const delay=ms=>new Promise(r=>setTimeout(r,ms));const bounded=async(p,ms=30000)=>{let t;try{return await Promise.race([p,new Promise((_,r)=>{t=setTimeout(()=>r(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(t)}};const cases=[];
try{for(const mode of ['player','studio']){
 const folder=join(out,mode),observation=join(folder,'observation');mkdirSync(folder);mkdirSync(observation);
 const f=await importedFixture(folder,exe),root=f.root,uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');let service,worker,child,client,exit,stderr='',evidence={mode,receipt:f.receipt,negativeCases:f.negativeCases,legacyPngDraft:f.legacyPngDraft};
 try{
  let state,control;
  if(mode==='studio'){
   service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath,observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
   assert.equal((await bounded(service.execute('player.preview.start',{quality:'high'}),120000)).status,'running');state=()=>service.execute('player.preview.status',{});control=op=>service.execute('player.preview.'+op,{});
  }else{
   const stage=join(folder,'stage');mkdirSync(stage);
   await bounded(new Promise((ok,fail)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch:stage,executable:exe,uiFontPath}});worker.once('message',m=>m.error?fail(Error(JSON.stringify(m.error))):ok(m));worker.once('error',fail)}),90000);
   const packagePath=join(stage,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:extensions';
   child=spawn(exe,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(folder,'saves'),'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:stage,windowsHide:true,stdio:['pipe','pipe','pipe']});
   child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);state=async()=>(await client.request('read-state')).state;control=op=>client.request(op);
  }
  await bounded((async()=>{while((await state()).tick<20)await delay(40)})());
  await control('pause');const tick=(await state()).tick;await delay(150);assert.equal((await state()).tick,tick);await control('resume');await bounded((async()=>{while((await state()).tick<=tick+3)await delay(40)})());
  if(service){const stopped=await control('stop');assert.equal(stopped.status,'stopped');assert(stopped.processRetired&&!stopped.forced);}else{await control('close');assert.deepEqual(await bounded(exit),{code:0,signal:null});}
  const reports=readdirSync(observation).filter(n=>n.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));
  evidence.framesPresented=report.framesPresented;evidence.retirement=report.retirement;evidence.status='PASS';cases.push(evidence);write(mode+'.json',evidence);console.log('PASS',mode);
 }finally{if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit);}writeFileSync(join(folder,'stderr.log'),stderr,{flag:'wx'});writeFileSync(join(folder,'partial.json'),JSON.stringify(evidence,null,2)+'\n',{flag:'wx'});}
}
 assert.deepEqual(currentNativeProcesses(),[]);assert.deepEqual(inventory(),before);for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
 write('result.json',{status:'PASS',binarySha256:binding.sha256,sourcesUnchanged:true,cases,scope:'Actual sourceDraft child process -> immutable PNG draft -> original catalog -> ordinary Player/NativePreviewService, pause/resume and full retirement. Dynamic plugins, mobile, performance and devices not qualified.'});
}catch(e){write('failure.json',{status:'FAIL',error:String(e),stack:e.stack,completed:cases});throw e;}
