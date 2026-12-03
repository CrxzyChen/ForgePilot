// Explicit, one-shot actual capture; output contains counters, never image bytes.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {audioAdvancedFixture} from '../audio-advanced/fixture.mjs';
import {NativeGameHostClient} from '../../../studio/runtime-host/adapters/native-game-host-client.ts';
import {prepareNativeTextures} from '../../../studio/workspace/native-texture-preparation.ts';
import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
const [bindingArg,attempt,consent]=process.argv.slice(2);
assert.equal(consent,'--allow-camera');assert.equal(process.platform,'win32');
const binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'),harness=sha(new URL(import.meta.url));
assert.equal(sha(exe),binding.sha256);for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
assert.deepEqual(currentNativeProcesses(),[]);
const out=resolve('artifacts/engine-product/N13',`media-devices-camera-${attempt}`);mkdirSync(out);
const write=(name,value)=>writeFileSync(join(out,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function bounded(p,ms=30000){let timer;try{return await Promise.race([p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('TIMEOUT '+ms)),ms)})]);}finally{clearTimeout(timer)}}
const inventory=()=>{const x=spawnSync('python',['-c',"import sys,json;sys.path.insert(0,'scripts/engine-product/layered');from sources import host_sources;print(json.dumps(host_sources()))"],{encoding:'utf8',windowsHide:true});assert.equal(x.status,0);return JSON.parse(x.stdout)};
const before=inventory();write('host-inputs.json',before);
const parent=join(out,'project'),stage=join(out,'stage');mkdirSync(parent);mkdirSync(stage);
const root=audioAdvancedFixture(parent).root,uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
let worker,child,client,exit,stderr='';const evidence={status:'RUNNING',budgetMs:2000,requestedFormat:{width:640,height:480,fps:30},imageSaved:false,imageUploaded:false};
try{
 await bounded(new Promise((accept,reject)=>{worker=new Worker(new URL('../../../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch:stage,executable:exe,uiFontPath}});worker.once('message',m=>m.error?reject(Error(JSON.stringify(m.error))):accept(m));worker.once('error',reject)}),90000);
 const packagePath=join(stage,'player.json');await prepareNativeTextures(exe,packagePath);const owner='preview:media-camera';
 child=spawn(exe,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--allow-camera-ms','2000','--media-root',resolve('fixtures/engine/media')],{cwd:stage,windowsHide:true,stdio:['pipe','pipe','pipe']});
 child.stderr.on('data',b=>{stderr+=b});exit=new Promise(r=>child.once('close',(code,signal)=>r({code,signal})));client=new NativeGameHostClient(child,owner);await bounded(client.ready,90000);
 const command=async(kind,fields={})=>(await client.media({version:'media-control/1',command:{kind,...fields}})).state.media;
 const until=predicate=>bounded((async()=>{for(;;){const v=await command('status');if(v.error)throw Error(v.error);if(predicate(v))return v;await delay(10)}})(),8000);
 await client.request('pause');await command('video',{path:'colors.bin'});await until(v=>v.frames>=3&&v.gpu.live&&v.gpu.draws>0);await command('stop');await until(v=>!v.active&&!v.gpu.live);
 const first=await command('inventory'),second=await command('inventory');assert.deepEqual(first.endpoints,second.endpoints);assert(first.endpoints.length>0);
 evidence.endpoints=first.endpoints;evidence.before=await command('status');const endpoint=first.endpoints[0].key;
 // This file is a consumed allocation, even if opening or validation fails.
 writeFileSync(resolve('artifacts/engine-product/N13/media-device-camera-windows-allocation-01.json'),JSON.stringify({budgetMs:2000,attempt,endpoint,consent:'User authorized <=2 seconds, memory-only; this allocation cannot be reused',createdAt:new Date().toISOString()})+'\n',{flag:'wx'});
 evidence.started=await command('camera',{endpoint,...evidence.requestedFormat});
 evidence.captured=await until(v=>v.frames>=evidence.before.frames+2&&v.gpu.live&&v.gpu.generation===v.generation&&v.gpu.draws>evidence.before.gpu.draws);
 assert.equal(evidence.captured.status,'camera');
 evidence.terminal=(await client.request('close')).state;assert.deepEqual(await bounded(exit),{code:0,signal:null});
 assert.equal(evidence.terminal.media.active,false);assert.equal(evidence.terminal.media.gpu.live,false);assert.equal(evidence.terminal.media.status,'scene-exit');assert(evidence.terminal.media.gpu.retired>evidence.before.gpu.retired);
 evidence.status='PASS';
}catch(error){evidence.status='FAIL';evidence.error=String(error);evidence.stack=error.stack;throw error;}
finally{
 if(client&&child?.exitCode===null){try{await bounded(client.request('close'));await bounded(exit)}catch{child.kill();await bounded(exit)}}
 client?.detach();if(worker)await worker.terminate();writeFileSync(join(out,'stderr.log'),stderr,{flag:'wx'});
 evidence.sourcesUnchanged=Object.entries(binding.sources).every(([p,h])=>sha(p)===h)&&JSON.stringify(inventory())===JSON.stringify(before)&&sha(new URL(import.meta.url))===harness;
 evidence.processesRetired=currentNativeProcesses().length===0;evidence.binarySha256=binding.sha256;evidence.harnessSha256=harness;
 write('result.json',evidence);assert(evidence.sourcesUnchanged&&evidence.processesRetired);console.log(evidence.status,out);
}
