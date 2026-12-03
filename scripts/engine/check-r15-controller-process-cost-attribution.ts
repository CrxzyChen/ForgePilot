import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {processObservation} from './reference-machine.ts';
import {runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r15-controller-process-cost-attribution',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-process-cost-attribution/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','controller-process-cost-attribution','DIAGNOSTIC_ISOLATED_ADVANCE_AND_REPEATED_POSE_REQUEST_NOT_QUALIFICATION',[{id:'actual-full-source7-release-advance-and-32pose-request-process-cpu-attribution',async run(){
 const f=createControllerPerformanceProjectFixture(out),d=prepareNativeProjectDefinition(f.root),client=new NativeRuntimeClient({executable:resolve('target/release/game-runtime.exe'),projectRoot:f.root});
 const phases=[];try{
  const id=await client.request<any>(d.command);let sequence=0;
  const advance=async()=>{const r=await client.request<any>({op:'advance',request:{protocol:'native-session/6',session:id.session,revision:id.revision,sequence:sequence++,expected_tick:id.tick,ticks:1,inputs:[[]]}});assert.equal(r.failure,null);id.tick=r.next_tick;return r;};
  for(let n=0;n<120;n++)await advance();assert(client.pid);
  for(const mode of ['advance','pose'] as const){
   const before=processObservation(client.pid),wireBefore=client.work,start=performance.now();
   for(let n=0;n<600;n++)if(mode==='advance')await advance();else{
    const r=await client.request<any>({op:'observe_animation_poses',request:{version:'native-animation-pose-observation/1',session:id.session,revision:id.revision,expected_tick:id.tick,
     actors:f.document.runtimeSource.bindings.map(b=>({instance:b.id,sourceHash:d.controllerResources!.poseSourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}))}});assert.equal(r.actors.length,32);assert.equal(r.tick,id.tick);
   }
   const after=processObservation(client.pid),wireAfter=client.work;
   phases.push({mode,requests:600,tick:id.tick,cpuMsPerRequest:(after.cpuMs-before.cpuMs)/600,wallMsPerRequest:(performance.now()-start)/600,receivedBytesPerRequest:(wireAfter.receivedBytes-wireBefore.receivedBytes)/600,dispatchedBytesPerRequest:(wireAfter.dispatchedBytes-wireBefore.dispatchedBytes)/600,before,after});
  }
 }finally{await client.dispose();}
 const raw=join(out,'attribution.json');writeFileSync(raw,JSON.stringify({phases,scope:'Actual child process CPU; pose phase repeatedly samples full32actors at one committed Tick with identity actor worlds, to attribute port cost. Not ordinary presentation cadence or parent qualification.'},null,2));files.push(raw);
 return {raw,phases,qualification:'NOT_RUN'};
}}],['scripts/engine/check-r15-controller-process-cost-attribution.ts',...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','docs/design/R15-ADMITTED-CONTROLLER-TRACK-CONTRACT.json'],()=>files);
