// One ordinary Host per Node process. Configuration is inherited only by this Host.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {mkdirSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {NativePreviewService} from '../../../studio/workspace/native-preview-service.ts';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
const [exe,root,out,mode]=process.argv.slice(2);mkdirSync(out);
const observation=join(out,'observation');mkdirSync(observation);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const bounded=async(p,ms=120000)=>{let t;try{return await Promise.race([p,new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})])}finally{clearTimeout(t)}};
let service,child,client,worker,exit,stderr='',retired=false,pauseTick=null;const samples=[];
try{
 let state;
 if(mode==='studio'){
  service=new NativePreviewService({projectRoot:root,executable:exe,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),observation:{version:'native-game-host-observation/1',frames:32768,directory:observation}});
  assert.equal((await bounded(service.execute('player.preview.start',{quality:'high'}))).status,'running');
  state=async()=>{const r=await service.execute('player.preview.status',{});assert(['running','paused'].includes(r.status),JSON.stringify(r));return r;};
 }else{
  const scratch=join(out,'stage');mkdirSync(scratch);
  await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable:exe,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}));
  const packagePath=join(scratch,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:n13-network';
  child=spawn(exe,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--native-host-observation',JSON.stringify({version:'native-game-host-observation/1',frames:32768,report:join(observation,'player.json')})],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
  child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready);
  state=async()=>{const r=(await client.request('read-state')).state;assert(!r.failed,JSON.stringify(r));return r;};
 }
 process.send?.({event:'ready'});
 // Parent closes both peers together after both have crossed all SDK oracles.
 let stop=false;process.on('message',m=>{if(m?.op==='stop')stop=true;});
 await bounded((async()=>{while(!stop){const s=await state();samples.push(s);process.send?.({event:'tick',tick:s.tick});
  if(pauseTick===null&&s.tick>=120){if(service)await service.execute('player.preview.pause',{});else await client.request('pause');pauseTick=(await state()).tick;await delay(250);assert.equal((await state()).tick,pauseTick);if(service)await service.execute('player.preview.resume',{});else await client.request('resume');}
  await delay(120);}})());
 if(service){const r=await service.execute('player.preview.stop',{});assert.equal(r.status,'stopped');assert(r.processRetired&&!r.forced);}else{await client.request('close');assert.deepEqual(await bounded(exit,30000),{code:0,signal:null});}
 retired=true;
 const reports=readdirSync(observation).filter(p=>p.endsWith('.json'));assert.equal(reports.length,1);const report=JSON.parse(readFileSync(join(observation,reports[0])));
 assert.equal(report.failure,null);assert(report.framesPresented>0);assert(Object.values(report.retirement).every(v=>v===true));assert(samples.at(-1).tick>=720);
 const logs=mode==='studio'?readdirSync(observation).filter(p=>p.endsWith('.jsonl')||p.endsWith('.log')).map(p=>readFileSync(join(observation,p),'utf8')).join('\n'):stderr;
 const retirement=logs.split('\n').flatMap(l=>{try{const r=JSON.parse(l);return r.version==='network-retirement/1'?[r]:[]}catch{return []}}).at(-1);
 assert(retirement?.retired&&retirement.work.closed,'Missing network retirement receipt');assert(retirement.work.handshakes>=1);
 assert(pauseTick>=120);writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',mode,frames:report.framesPresented,finalTick:samples.at(-1).tick,pauseTick,retired,network:retirement,report:join(observation,reports[0])},null,2)+'\n',{flag:'wx'});
 process.send?.({event:'done'});
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(error),stack:error.stack,samples},null,2)+'\n',{flag:'wx'});process.send?.({event:'failed',error:String(error)});process.exitCode=1;}
finally{if(service)await service.dispose();if(worker)await worker.terminate();client?.detach();if(child&&child.exitCode===null){child.kill();await bounded(exit,30000);}writeFileSync(join(out,'stderr.log'),stderr,{flag:'wx'});process.disconnect?.();}
