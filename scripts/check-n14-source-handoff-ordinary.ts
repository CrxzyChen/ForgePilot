import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { composeProject } from '../studio/project/template-composer.ts';
import { NativePreviewService } from '../studio/workspace/native-preview-service.ts';
import { NativeGameHostClient } from '../studio/runtime-host/adapters/native-game-host-client.ts';
import { prepareNativeTextures } from '../studio/workspace/native-texture-preparation.ts';
import { runtimeProjectRevision } from '../studio/runtime-host/runtime-input-log.ts';
import type { SourceHandoff } from '../studio/contracts/source-handoff.ts';

const bindingPath=resolve(process.argv[2]??'artifacts/engine-product/N11/build-ordinary-ca01-windows-01/binding.json');
const binding=JSON.parse(readFileSync(bindingPath,'utf8'));
const executable=resolve(dirname(bindingPath),binding.executable);
const sha=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(executable),binding.sha256);
for(const [path,hash]of Object.entries(binding.sources))assert.equal(sha(path),hash,path);
const out=mkdtempSync(resolve('artifacts/engine-product/N14/01-source-handoff/ordinary-'));
const uiFontPath=resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf');
const bounded=async<T>(promise:Promise<T>,label:string,ms=60000)=>{let timer:ReturnType<typeof setTimeout>;try{return await Promise.race([promise,new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(Error(label)),ms);})]);}finally{clearTimeout(timer!);}};
const results:unknown[]=[],rejections:unknown[]=[];
for(const preset of ['empty-2d','empty-3d'] as const) {
  const root=join(out,preset);mkdirSync(root);
  composeProject({destination:root,templateRoot:resolve('templates'),name:'N14 '+preset,namespace:'n14-'+preset,engineVersion:'0.4.0-preview.1',preset});
  const manifest=JSON.parse(readFileSync(join(root,'project.aigame.json'),'utf8'));
  const runtime=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));
  const provenance={manifest:sha(join(root,'project.aigame.json')),runtime:sha(join(root,'scripts/runtime.json')),registry:{path:runtime.registry,sha256:sha(join(root,runtime.registry))},sdk:sha(join(root,'scripts/game-sdk.d.ts')),resourceCatalog:runtime.resources??null,bindings:{scene:runtime.scene,modules:runtime.modules,systems:runtime.systems,input_actions:runtime.input_actions},selectedComponents:runtime.builtin_components,version:runtime.version};
  const source:SourceHandoff={version:'studio-source-handoff/1',projectRoot:root,files:['project.aigame.json','scripts/runtime.json'].map(path=>({path,hash:sha(join(root,path))}))};
  const service=new NativePreviewService({projectRoot:root,executable,uiFontPath});
  try {
    const started=await bounded(service.execute('player.preview.start',{source}),preset+' Studio start',90000);
    assert.equal(started.status,'running');assert.equal(started.projectRevision,runtimeProjectRevision(root));
    assert.equal((await service.execute('player.preview.pause',{})).status,'paused');
    const step=await service.execute('player.preview.step',{});assert.equal(step.status,'paused');
    assert.equal((await service.execute('player.preview.resume',{})).status,'running');
    const restarted=await bounded(service.execute('player.preview.restart',{source}),preset+' restart',90000);
    assert.equal(restarted.status,'running');assert.equal(restarted.projectRevision,started.projectRevision);
    const stopped=await service.execute('player.preview.stop',{});assert(stopped.processRetired&&!stopped.forced);
    results.push({preset,host:'Studio NativePreviewService',status:'PASS',started,restarted,stopped,source,manifest,runtime,provenance});
  } finally { await service.dispose(); }
  const scratch=join(out,preset+'-stage');mkdirSync(scratch);
  const worker=new Worker(new URL('../studio/workspace/player-diagnostic-worker.ts',import.meta.url),{workerData:{root,scratch,executable,uiFontPath,purpose:'preview',source}});
  const prepared=await bounded(new Promise<{projectRevision:string;error?:unknown}>((accept,reject)=>{worker.once('message',accept);worker.once('error',reject);}),preset+' Player prepare');
  await worker.terminate();assert(!prepared.error,JSON.stringify(prepared));assert.equal(prepared.projectRevision,runtimeProjectRevision(root));
  const packagePath=join(scratch,'player.json');await prepareNativeTextures(executable,packagePath);
  const owner='preview:n14-'+preset;
  const child=spawn(executable,['--package',packagePath,'--render-quality','high','--native-host-stdio','native-game-host/1','--native-host-owner',owner,'--save-root',join(scratch,'saves')],{cwd:scratch,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let stderr='';child.stderr.on('data',b=>{stderr+=b;});
  const exit=new Promise((accept,reject)=>{child.once('close',(code,signal)=>accept({code,signal}));child.once('error',reject);});
  const client=new NativeGameHostClient(child,owner);
  try {
    await bounded(client.ready,preset+' Player ready',90000);
    const paused=await client.request('pause');const stepped=await client.request('step');await client.request('resume');
    await client.request('close');const closed=await bounded(exit,preset+' Player close');assert.deepEqual(closed,{code:0,signal:null});
    results.push({preset,host:'Player',status:'PASS',projectRevision:prepared.projectRevision,paused,stepped,closed});
  } finally { if(child.exitCode===null)child.stdin.end();writeFileSync(join(out,preset+'-player.log'),stderr); }
  // Unknown explicit version remains an admission failure, never a fallback.
  for (const [name,mutation,expected] of [
    ['unknown-version',{...runtime,version:'game-project/unknown'},'NATIVE_PROJECT_VERSION'],
    ['unselected-light-probes',{...runtime,builtin_components:[...runtime.builtin_components,'render:light-probes']},'NATIVE_LIGHT_PROBES_SELECTION_REQUIRED'],
  ] as const) {
    writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify(mutation));
    const rejected=new NativePreviewService({projectRoot:root,executable,uiFontPath});
    try { await assert.rejects(rejected.execute('player.preview.start',{}),e=>(e as {code?:string}).code===expected); assert(rejected.snapshot().processRetired);rejections.push({preset,name,status:'PASS',code:expected}); }
    finally { await rejected.dispose(); }
  }
  writeFileSync(join(root,'scripts/runtime.json'),JSON.stringify(runtime,null,2)+'\n');
}
writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:process.platform,executable:binding.sha256,results,rejections,limits:['Ordinary native/service paths; GUI evidence is separate. No performance or physical-device qualification.']},null,2)+'\n');
console.log(JSON.stringify({status:'PASS',out,cases:results.length}));
