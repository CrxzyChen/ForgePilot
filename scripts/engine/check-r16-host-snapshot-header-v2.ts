import assert from 'node:assert/strict';
import {cpSync,existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createHostPresentationDecoders} from '../../studio/presentation/host-presentation-decoders.ts';

const base=resolve(process.argv[2]!),mode=process.argv[3]!,spec=JSON.parse(readFileSync(join(base,'contract.json'),'utf8'));
assert(spec.modes.includes(mode));assert.equal(spec.status,'FROZEN_BEFORE_HOST_ACTORS');
const hash=(p:string)=>createHash('sha256').update(readFileSync(p)).digest('hex');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(join(base,'bindings.json'),'utf8'))))assert.equal(hash(p),h,p);
const out=join(base,mode);assert(!existsSync(join(out,'execution-start.json')),'ONE_SHOT_ALREADY_STARTED');
writeFileSync(join(out,'execution-start.json'),JSON.stringify({pid:process.pid,at:new Date().toISOString()}));
const project=join(out,'project');cpSync(spec.sourceProject,project,{recursive:true});
const selection=JSON.parse(readFileSync(join(project,'scripts/runtime.json'),'utf8'));
assert.equal(selection.version,'game-project/10');
const manifest=JSON.parse(readFileSync(join(project,'project.aigame.json'),'utf8'));
assert.equal(manifest.templates.find((t:any)=>t.id==='core:game-sdk').version,'2.0.0-preview.10');
const {NativeSessionHost}=await import(pathToFileURL(join(out,'host.ts')).href);
const cases:any[]=[];let host:any;let failure:unknown;
const check=async(id:string,fn:()=>unknown|Promise<unknown>)=>{try{cases.push({id,status:'PASS',details:await fn()});}catch(e){cases.push({id,status:'FAIL',error:String(e)});throw e;}};
try{
 host=await NativeSessionHost.open(project,spec.runtime,{render:true,observe:true,componentObservation:'presentation-audio2-components/1',compilerBackend:{imageInspectorExecutable:spec.imageInspector,uiFontPath:spec.font}},
   {workerUrl:pathToFileURL(resolve('studio/workspace/runtime-session-worker.ts')),decoders:createHostPresentationDecoders});
 await check('actual-current-host-snapshots-and-public-mutation-isolation',()=>{
  const a=host.identity,b=host.identity;assert(a&&b);assert.deepEqual(a,b);assert.notEqual(a,b);assert.notEqual(a.components,b.components);assert.deepEqual(a.components,[]);
  const r=host.renderSnapshot(7,19),s=host.audioSnapshot();assert(r&&s);assert(Object.isFrozen(r)&&Object.isFrozen(s));
  assert.equal(r.sessionId,a.session);assert.equal(r.tick,a.tick);assert.equal(s.session,a.session);assert.equal(s.revision,a.revision);assert.equal(s.tick,a.tick);assert.equal(r.generation,7);assert.equal(r.sequence,19);
  a.session='session:mutated';a.revision='revision:mutated';a.tick=-1;a.failed=true;a.components.push({poison:true});
  assert.deepEqual(host.identity,b);assert.deepEqual(host.renderSnapshot(7,19),r);assert.deepEqual(host.audioSnapshot(),s);
  return{identityKeys:Object.keys(b),components:b.components.length,audioVersion:s.payload.version};
 });
 await check('fixed5000-snapshot-pairs-deep-clone-count',()=>{
  const clone=globalThis.structuredClone;let calls=0;const referenceRender=host.renderSnapshot(3,11),referenceAudio=host.audioSnapshot();const start=performance.now();
  try{
   globalThis.structuredClone=((...args:Parameters<typeof clone>)=>{calls++;return Reflect.apply(clone,globalThis,args);})as typeof clone;
   for(let i=0;i<5000;i++){const r=host.renderSnapshot(3,11),a=host.audioSnapshot();assert.equal(r.payload,referenceRender.payload);assert.equal(a.payload,referenceAudio.payload);assert.equal(r.sessionId,referenceRender.sessionId);assert.equal(a.tick,referenceAudio.tick);}
  }finally{globalThis.structuredClone=clone;}
  assert.equal(calls,mode==='baseline'?10000:0);return{pairs:5000,deepCloneCalls:calls,elapsedMs:performance.now()-start,desiredNoDeepClonePath:mode==='candidate'?'PASS':'BASELINE_OVERHEAD_PRESENT',scope:'Operation-count microcheck only; no heap/RSS performance qualification'};
 });
 await check('ordered-advance-immutable-prior-snapshots-and-checkpoint-restore',async()=>{
  const oldRender=host.renderSnapshot(3,11),oldAudio=host.audioSnapshot(),oldIdentity=host.identity,serialized=JSON.stringify([oldRender,oldAudio]);
  for(let batch=0;batch<2;batch++){const advanced=await host.advance(Array.from({length:8},()=>[]));assert.equal(advanced.failure,null);}assert.equal(host.tick,oldIdentity.tick+16);
  assert.equal(JSON.stringify([oldRender,oldAudio]),serialized);
  const next=host.identity;assert.equal(host.renderSnapshot(4,12).tick,next.tick);assert.equal(host.audioSnapshot().tick,next.tick);
  const saved=await host.checkpoint();await host.advance([[]]);await host.restore(saved);assert.deepEqual(await host.checkpoint(),saved);
  const restored=host.identity;assert.notEqual(restored.session,next.session);assert.equal(host.renderSnapshot(4,13).sessionId,restored.session);assert.equal(host.audioSnapshot().revision,restored.revision);
  return{tickAfterAdvance:next.tick,tickAfterRestore:restored.tick};
 });
 await check('terminal-resource-retirement-and-no-snapshots',async()=>{
  const pid=host.pid;await host.close('retire-compiler');assert.deepEqual(host.residency,{worker:0,native:0,requests:0});assert.equal(host.audioSnapshot(),undefined);assert.equal(host.renderSnapshot(1,0),undefined);assert.throws(()=>process.kill(pid,0));return{nativePid:pid};
 });
}catch(e){failure=String((e as Error)?.stack??e);}finally{await host?.close('retire-compiler').catch((e:unknown)=>{failure??=String(e);});await NativeSessionHost.shutdownIdleWorkers();}
const result={identity:spec.identity,mode,status:failure?'FAIL':'PASS',failure,cases,projectVersion:selection.version,installedGameSdk:'2.0.0-preview.10',hostSha256:hash(join(out,'host.ts')),productSha256:hash(spec.source),productChanged:false,qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({mode,status:result.status,cases,failure,qualification:'NOT_RUN'}));process.exitCode=failure?1:0;
