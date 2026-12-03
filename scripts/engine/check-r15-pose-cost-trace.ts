import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawn} from 'node:child_process';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {NativeRuntimeClient} from '../../studio/runtime-host/adapters/native-runtime-client.ts';
import {runEngineGate} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
mkdirSync('artifacts/engine-functional/r15-pose-cost-trace',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-pose-cost-trace/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-pose-cost-trace.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','pose-cost-trace','ACTUAL_RELEASE_BOUNDED_OPT_IN_STAGE_TRACE_DEFAULT_EQUALITY_NOT_QUALIFICATION',[{id:'full32actor-source7-default-and-trace-100queries-identical-pose-and-complete-save-bounded-stderr',async run(){
 const f=createControllerPerformanceProjectFixture(out),definition=prepareNativeProjectDefinition(f.root),measurements=[];let expectedPose:unknown,expectedCheckpoint:unknown;
 for(const trace of [false,true]){
  const child=spawn(resolve('target/release/game-runtime.exe'),trace?['--trace-pose-cost']:[],{cwd:f.root,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let stderr='';child.stderr.on('data',part=>{stderr+=part.toString();});
  const client=new NativeRuntimeClient({executable:resolve('target/release/game-runtime.exe'),projectRoot:f.root,transport:child});
  let id:any,pose:any,checkpoint:any;
  try{
   id=await client.request(definition.command);
   for(let sequence=0;sequence<135;sequence++){
    const r=await client.request<any>({op:'advance',request:{protocol:'native-session/6',session:id.session,revision:id.revision,sequence,expected_tick:id.tick,ticks:1,inputs:[[]]}});assert.equal(r.failure,null);id.tick=r.next_tick;
   }
   const actors=f.document.runtimeSource.bindings.map(b=>({instance:b.id,sourceHash:definition.controllerResources!.poseSourceHash,actorWorld:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]}));
   for(let n=0;n<100;n++){
    const r=await client.request<any>({op:'observe_animation_poses',request:{version:'native-animation-pose-observation/1',session:id.session,revision:id.revision,expected_tick:id.tick,actors}});
    assert.equal(r.actors.length,32);assert.equal(r.tick,135);delete r.session;
    if(pose===undefined)pose=r;else assert.deepEqual(r,pose);
   }
   const result:any=await client.request({op:'checkpoint_physics',session:id.session,revision:id.revision});assert.equal(result.version,'native-physics-transfer/1');checkpoint=result;
  }finally{await client.dispose();}
  if(expectedPose===undefined){expectedPose=pose;expectedCheckpoint=checkpoint;}else{assert.deepEqual(pose,expectedPose);assert.deepEqual(checkpoint,expectedCheckpoint);}
  assert(Buffer.byteLength(stderr)<65536);const rows=stderr.trim()?stderr.trim().split(/\r?\n/).map(line=>JSON.parse(line)):[];
  if(trace){assert.equal(rows.length,128);assert.equal(rows.filter(r=>r.phase==='sample-and-value').length,64);assert.equal(rows.filter(r=>r.phase==='response-write').length,64);
   for(const row of rows){assert.equal(row.version,'native-pose-cost-trace/1');if(row.phase==='sample-and-value'){assert.equal(row.tick,135);assert(Number.isFinite(row.sample_wall_ms)&&row.sample_wall_ms>=0);assert(Number.isFinite(row.value_wall_ms)&&row.value_wall_ms>=0);assert.equal(row.value_materialization,'DIAGNOSTIC_ORACLE_ONLY');}else {assert(Number.isFinite(row.write_wall_ms)&&row.write_wall_ms>=0);assert.equal(row.encoding,'DIRECT_TYPED_ATOMIC_FRAME');}}
  }else assert.equal(stderr,'');
  const path=join(out,'trace-'+trace+'.json');writeFileSync(path,JSON.stringify({rows,stderrBytes:Buffer.byteLength(stderr),queries:100,committedTicks:135,actors:32,scope:'Opt-in stage wall attribution. Response write includes pipe/consumer backpressure. Not ordinary CPU or whole-parent qualification.'},null,2));files.push(path);
  measurements.push({trace,path,records:rows.length,stderrBytes:Buffer.byteLength(stderr),poseAndFullPhysicsSaveEquality:'EXACT'});
 }
 files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
 return {measurements,qualification:'NOT_RUN'};
}}],['scripts/engine/check-r15-pose-cost-trace.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/game-runtime.exe','docs/design/R15-POSE-COST-TRACE-CONTRACT.json','docs/design/R15-TYPED-PROCESS-REPLY-CONTRACT.json'],()=>files);
