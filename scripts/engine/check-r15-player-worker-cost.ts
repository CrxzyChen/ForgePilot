import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-player-worker-cost',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-player-worker-cost/run-')),files:string[]=[];
const deps=await build({entryPoints:['scripts/engine/check-r15-player-worker-cost.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const f=createControllerPerformanceProjectFixture(out),compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-worker-cost',name:'Worker stages',version:'1'},f.manifest.scene,'functional-r15'),path=join(f.root,'worker-cost.json');writeFileSync(path,JSON.stringify(compiled.payload));
const percentile=(v:number[],p:number)=>[...v].sort((a,b)=>a-b)[Math.ceil(v.length*p)-1];
function run(name:string,selection?:string){
 const png=join(out,name+'.png'),env={...process.env};delete env.AI_GAME_PLAYER_WORKER_PROFILE;if(selection!==undefined)env.AI_GAME_PLAYER_WORKER_PROFILE=selection;
 const c=spawnSync(resolve('target/release/ai-game-player.exe'),['--package',path,'--smoke','12','--smoke-tick','720','--smoke-capture',png],{env,encoding:'utf8',windowsHide:true,timeout:120000,maxBuffer:32*1024*1024});
 const raw=join(out,name+'.process.json');writeFileSync(raw,JSON.stringify({exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr}));files.push(raw);assert(!c.error);assert.equal(c.status,0,c.stderr);files.push(png);
 const r=JSON.parse(c.stdout),profiles=c.stderr.split(/\r?\n/u).flatMap(line=>{try{const v=JSON.parse(line);return v.version==='native-worker-cost-profile/1'?[v]:[];}catch{return[];}});
 assert.equal(r.drawableCount,672);assert.equal(r.ticksExecuted,720);assert.equal(r.framesPresented,12);assert.equal(r.controllerWindowConstruction.residentOutputsAfterClose,0);
 assert.equal(r.controllerWindowConstruction.resources.actualSourceReads,1);assert.equal(r.controllerWindowConstruction.resources.actualMeshReads,4);assert.equal(r.controllerWindowConstruction.runtimeWork.moduleCompilations,1);
 assert.equal(r.controllerWindowConstruction.runtimeWork.posePacketMaterializations,0);
 return{r,profiles,png,raw};
}
await runEngineGate('R15','r15-render-animation/1','player-worker-cost','ACTUAL_RELEASE_PARENT_SOURCE720_DEFAULT_IMAGE_EQUALITY_AND_WORKER_STAGE_DIAGNOSIS_NOT_QUALIFICATION',[
 {id:'actual-default-off-worker-cost-observation-preserves-parent-fixed-source720-image',run(){
  const d=run('default');assert.equal(d.profiles.length,0);const o=run('observed','720');assert.equal(o.profiles.length,1);assert(readFileSync(d.png).equals(readFileSync(o.png)));
  const profile=o.profiles[0];assert.equal(profile.status,'MEASURED');assert.equal(profile.omittedTicks,0);assert.equal(profile.pending,false);assert.equal(profile.rows.length,720);
  profile.rows.forEach((row:any,i:number)=>{assert.equal(row.tick,i+1);assert.equal(row.beforeTick,i);assert.equal(row.status,'completed');assert.equal(row.beforeSession,row.session);assert.equal(row.beforeRevision,row.revision);assert.deepEqual(row.calls,[1,1,1]);for(const key of['stepMs','snapshotMs','controllerMs'])assert(Number.isFinite(row[key])&&row[key]>=0);});
  const rows=profile.rows.slice(120,720),stages=Object.fromEntries(['stepMs','snapshotMs','controllerMs'].map(key=>{const values=rows.map((r:any)=>r[key]);return[key,{mean:values.reduce((a:number,b:number)=>a+b,0)/600,p95:percentile(values,.95),p99:percentile(values,.99)}];}));
  const report=join(out,'stages.json');writeFileSync(report,JSON.stringify({stages,profile},null,2));files.push(report);
  return{default:d.raw,observed:o.raw,actualPngBytesEqual:true,sourceTicks:720,warmSourceTicks:120,sampledSourceTicks:600,stages,qualification:'NOT_RUN',scope:'Actual ordinary Release worker/window. Stage elapsed time excludes channel waits and main/render thread; not OS CPU or end-to-end frame. Exact PNG equality alone does not establish solver/checkpoint equality.'};
 }},
 {id:'actual-observation-capacity-overrun-remains-truncated-with-original-parent-image',run(){
  const small=run('bounded','1');assert.equal(small.profiles.length,1);const p=small.profiles[0];assert.equal(p.status,'TRUNCATED');assert.equal(p.rows.length,1);assert.equal(p.omittedTicks,719);assert.equal(p.pending,false);assert(readFileSync(join(out,'default.png')).equals(readFileSync(small.png)));
  return{raw:small.raw,omittedTicks:p.omittedTicks,actualPngBytesEqual:true,qualification:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-player-worker-cost.ts',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),'target/release/ai-game-player.exe','docs/design/R15-PLAYER-WORKER-COST-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json'],()=>[...files,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name))]);
