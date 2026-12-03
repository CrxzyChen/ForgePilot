// Bounded attribution only: direct installed host, no renderer/FPS qualification.
import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {readJson,hashFile} from './evidence.ts';

const basis='artifacts/engine-functional/r18-studio-phases/prepared-egXEBC/review.json';
assert.equal(hashFile(basis),'a937d110fdf836df373e8a1a4d8f6de31aef42f9fb33cbb26d8739f0bcf7e14f');
const profile=readJson('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');
assert.equal(hashFile(profile.sourceJourney.path),profile.sourceJourney.sha256);
const seed=readJson(profile.sourceJourney.path).find(r=>r.id==='mixed');assert.equal(seed.status,'PASS');
const desktop=readJson(profile.preparedDelivery.path);
const releasePath=resolve('artifacts/engine-functional/r18-current-release/prepared-GDRGrJ/build-binding.json'),release=readJson(releasePath);
assert.equal(hashFile(releasePath),'a8729d7757c083b8da8674ab3f7affaa8c4a191b2ff60bc13d41665d4ec2e393');
const base=resolve('artifacts/engine-functional/r18-pose-path');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),root=join(out,'project'),bindings={};
const bind=(p,h=hashFile(p))=>{assert.equal(hashFile(p),h,p);bindings[resolve(p)]=h;};
for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(root,p);bind(from,h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);bind(to,h);}
const variants=[{name:'development',runtime:join(desktop.applicationRoot,'target/debug/game-runtime.exe'),player:join(desktop.applicationRoot,'target/debug/ai-game-player.exe')},{name:'release',runtime:release.executables.find(e=>e.name==='game-runtime').path,player:release.executables.find(e=>e.name==='ai-game-player').path}];
for(const v of variants){bind(v.runtime);bind(v.player);}
for(const e of release.executables)bind(e.path,e.sha256);
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
for(const p of [...Object.keys(deps.metafile.inputs),basis,releasePath,profile.sourceJourney.path,profile.preparedDelivery.path,'third-party/ai-game-sans-sc/AIGameSansSC.ttf',process.execPath])bind(p);
writeFileSync(join(out,'preactor.json'),JSON.stringify({identity:'r18-pose-path/1',basis,variants,warmupTicks:24,measuredTicks:120,seed:1801,render:true,bindings,scope:'Direct host attribution: preserve installed deflate decoder and record only timings, no overridden request path. Same mixed source and exact actor pose comparison across builds; no window, FPS, memory or observer qualification.'},null,2)+'\n');
const rows=[];let firstActors;
for(const variant of variants){
 const client=new NativeRuntimeClient({projectRoot:root,executable:variant.runtime}),original=client.requestDecoded.bind(client),pose=[];
 client.requestDecoded=async(command,decode,installed)=>{
  assert.equal(command.op,'observe_animation_poses');assert.equal(installed?.command.delivery,'native-animation-pose-deflate-f64/1');
  let decodeMs=0;const started=performance.now();
  const result=await original(command,decode,{...installed,decode(value){const t=performance.now();try{return installed.decode(value);}finally{decodeMs+=performance.now()-t;}}});
  pose.push({tick:command.request.expected_tick,totalMs:performance.now()-started,decodeMs});return result;
 };
 const row={name:variant.name,status:'RUNNING',advances:[],pose,pid:client.pid,closed:false};rows.push(row);
 let host;
 try{
  host=await NativeProjectSession.open(root,variant.runtime,{client,render:true,observe:false,seed:1801,compilerBackend:{imageInspectorExecutable:variant.player,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')}});
  for(let tick=0;tick<144;tick++){const start=performance.now(),reply=await host.advance([[]]);row.advances.push({tick:tick+1,totalMs:performance.now()-start});assert.equal(reply.failure,null);assert.equal(reply.next_tick,tick+1);}
  const actors=host.renderSnapshot(1,144).payload.controller.observation.actors;
  assert.equal(actors.length,32);assert.equal(pose.length,145);
  if(firstActors)assert.deepEqual(actors,firstActors);else firstActors=structuredClone(actors);
  row.status='PASS';
 }catch(error){row.status='FAIL';row.error=String(error.stack??error);throw error;}
 finally{await(host?.close()??client.dispose());row.closed=true;writeFileSync(join(out,'observations.json'),JSON.stringify({rows,qualification:'NOT_RUN'},null,2)+'\n');}
}
const stats=a=>{const v=a.toSorted((a,b)=>a-b);return{count:v.length,p50Ms:(v[59]+v[60])/2,p95Ms:v[Math.ceil(v.length*.95)-1],maxMs:v.at(-1)};};
const summary=rows.map(r=>{const samples=r.pose.filter(p=>p.tick>24);assert.equal(samples.length,120);return{name:r.name,pose:stats(samples.map(p=>p.totalMs)),decode:stats(samples.map(p=>p.decodeMs)),requestOutsideDecoder:stats(samples.map(p=>p.totalMs-p.decodeMs)),advance:stats(r.advances.filter(p=>p.tick>24).map(p=>p.totalMs))};});
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const result={identity:'r18-pose-path/1',status:'PASS_DIAGNOSTIC_ONLY',qualification:'NOT_RUN',formalAdmission:false,bindings,summary,actorPoseParity:true,normalCloses:2,preactor:{path:join(out,'preactor.json'),sha256:hashFile(join(out,'preactor.json'))},raw:{path:join(out,'observations.json'),sha256:hashFile(join(out,'observations.json'))}};
const path=join(out,'record.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path,sha256:hashFile(path),summary}));
