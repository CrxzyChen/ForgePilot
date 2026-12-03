import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { readInstalledSdkContract } from '../../studio/capabilities/installed-sdk-contract.ts';
import type { SceneComponentDocument } from '../../studio/contracts/scene-documents.ts';
import { hashFile } from '../engine/evidence.ts';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';

const rust=verifiedRustRegression();mkdirSync('artifacts/engine-product/N03',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-product/N03/spatial-propagation-'));
const control=await build({stdin:{contents:"export {NativeProjectSession} from './studio/workspace/project-session-service.ts';export {StudioCommandRegistry} from './studio/workspace/studio-command-registry.ts';export {NativeSessionHost} from './studio/workspace/session-host-service.ts';export {prepareNativePlayerPackage} from './studio/workspace/player-build-service.ts';",resolveDir:process.cwd(),sourcefile:'spatial-control.ts'},outfile:join(out,'control/main.mjs'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const worker=await build({entryPoints:['studio/workspace/runtime-session-worker.ts'],outfile:join(out,'native-session-worker/worker.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const own=await build({entryPoints:[import.meta.filename],write:false,outfile:join(out,'preparation.js'),bundle:true,platform:'node',format:'esm',packages:'external',metafile:true});
const installed=await import(pathToFileURL(join(out,'control/main.mjs')).href);
const exe=resolve('target/debug/game-runtime.exe'),player=resolve('target/debug/ai-game-player.exe');
const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'manager'),engineVersion:'0.4.0-preview.1'});
const artifacts:string[]=[];const record=(name:string,value:unknown)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2));artifacts.push(p);return p};
const cases:Array<{id:string;status:string;details?:unknown;error?:string}>=[];
const sources=[...new Set([import.meta.filename,'sdk/game-sdk/game-sdk.d.ts','docs/development/contracts/N03-SPATIAL-PROPAGATION.md',...Object.keys(own.metafile!.inputs),...Object.keys(control.metafile!.inputs),...Object.keys(worker.metafile!.inputs),rust.report,...Object.keys(rust.binaries)])].filter(p=>p!=='spatial-control.ts');
const hashes:Record<string,string>=Object.fromEntries(sources.map(p=>[p,hashFile(p)]));
async function check(id:string,run:()=>Promise<unknown>){try{cases.push({id,status:'PASS',details:await run()})}catch(error){cases.push({id,status:'FAIL',error:String(error instanceof Error?error.stack:error)})}}
for(const [preset,version,spaces] of [['empty-2d','game-project/6',['2d']],['empty-3d','game-project/7',['3d']],['empty','game-project/8',['2d','3d']]] as const){
 const project=manager.createProject({parentDirectory:out,directoryName:preset,name:'Spatial '+preset,preset,initializeGit:false}),root=project.root;
 const put=(p:string,v:unknown)=>writeFileSync(join(root,p),typeof v==='string'?v:JSON.stringify(v,null,2));
 const manifest=JSON.parse(readFileSync(join(root,'scripts/runtime.json'),'utf8'));assert.equal(manifest.version,version);assert.equal(readFileSync(join(root,'scripts/game-sdk.d.ts'),'utf8'),readInstalledSdkContract().content);
 manifest.builtin_components=[...new Set([...manifest.builtin_components,...(spaces.includes('3d' as never)?['spatial:bounds3d']:[])])];
 manifest.modules=[{id:'spatial:module',source:'scripts/spatial.ts'}];manifest.systems=[{id:'spatial:run',module:'spatial:module',export:'run',writable:[],object_namespace:'spatial'}];put('scripts/runtime.json',manifest);
 const scene=JSON.parse(readFileSync(join(root,manifest.scene),'utf8'));
 const names=['root','child','leaf','static',...Array.from({length:508},(_,i)=>'background-'+i)];
 scene.objects=names.map((name,i)=>({id:'spatial:'+name,name,parentId:i===1?'spatial:root':i===2?'spatial:child':null,enabled:true,visible:true,locked:false,order:i,components:spaces.flatMap((space):SceneComponentDocument[]=>{
  const position=i===3?100:i<3?i*5:1000+i*4;
  return space==='2d'?[{id:'instance:t2',type:'core:transform2d',enabled:true,data:{position:{x:position,y:0},rotation:0,scale:{x:1,y:1}}},{id:'instance:s2',type:'render:shape2d',enabled:true,data:{shape:'rectangle',size:{x:2,y:2},color:'#ffffff',layer:0}}]:[{id:'instance:t3',type:'core:transform3d',enabled:true,data:{position:{x:0,y:0,z:position},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}},{id:'instance:s3',type:'spatial:bounds3d',enabled:true,data:{min:{x:-1,y:-1,z:-1},max:{x:1,y:1,z:1},layers:1}}];
 })}));put(manifest.scene,scene);
 const source=`import {defineSystem} from '@aigame/sdk';
 const spaces=${JSON.stringify(spaces)},mixed=${spaces.length===2};
 const check=(ok,message)=>{if(!ok)throw Error(message)};
 export const run=defineSystem({onFixedUpdate(ctx){const results={};for(const space of spaces){
 const request={kind:'nearest',point:[0,0,0],radius:200,limit:256,...(mixed?{space}:{})};
 const before=ctx.querySpatialSnapshot(request);check(before.snapshotTick===ctx.tick,'snapshot Tick');
 const expected=ctx.tick===0?[['spatial:root',0],['spatial:child',4],['spatial:leaf',14],['spatial:static',99]]:ctx.tick===2?[['spatial:root',19],['spatial:static',99],['spatial:child',104]]:[['spatial:root',19],['spatial:child',24],['spatial:leaf',34],['spatial:static',99]];
 check(JSON.stringify(before.hits.map(h=>[h.object,h.distance]))===JSON.stringify(expected),'hierarchy oracle '+space+' Tick '+ctx.tick+': '+JSON.stringify(before.hits));
 if(ctx.tick===0)ctx.writeField('spatial:root',space==='2d'?'instance:t2':'instance:t3',space==='2d'?'/position/x':'/position/z',20);
 if(ctx.tick===1)ctx.setComponentEnabled('spatial:leaf',space==='2d'?'instance:s2':'instance:s3',false);
 if(ctx.tick===2)ctx.setComponentEnabled('spatial:leaf',space==='2d'?'instance:s2':'instance:s3',true);
 const after=ctx.querySpatialSnapshot(request);check(JSON.stringify(before)===JSON.stringify(after),'early uncommitted index');results[space]=before.hits;
 }if(ctx.tick===1)ctx.writeObjectState('spatial:child',{...ctx.readObject('spatial:child').local,parent:'spatial:static'});if(ctx.tick===2)ctx.writeObjectState('spatial:child',{...ctx.readObject('spatial:child').local,parent:'spatial:root'});ctx.setState(results);}});`;
 put('scripts/spatial.ts',source);
 for(const entry of readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile())){const p=join(entry.parentPath,entry.name);if(!p.replaceAll('\\','/').includes('/.aigame/local/'))hashes[p]=hashFile(p)}
 await check(preset+'-ordinary-queries-propagation-rebuild-static-work',async()=>{
  const session=await installed.NativeProjectSession.open(root,exe,{observe:true,observeSdkAccess:true,observeSdkSpatial:true});let rebuilt;
  try{const initial=await session.advance([[],[],[]]);record(preset+'-initial',initial);assert.equal(initial.failure,null,JSON.stringify(initial.failure));
   const checkpoint=await session.checkpoint();rebuilt=await installed.NativeProjectSession.open(root,exe,{observe:true,observeSdkAccess:true,observeSdkSpatial:true});await rebuilt.restore(checkpoint);
   const first=await session.advance([[]]),cold=await rebuilt.advance([[]]);assert.equal(first.failure,null);assert.equal(cold.failure,null);assert.deepEqual(first.ticks,cold.ticks);record(preset+'-rebuild',{checkpoint,incremental:first,reconstructed:cold});
   const batches=[];for(let i=0;i<8;i++){const batch=await session.advance(Array.from({length:8},()=>[]));batches.push(batch);assert.equal(batch.failure,null)}const stable=batches.at(-1)!;record(preset+'-steady',batches);assert.equal(batches.flatMap(b=>b.ticks).length,64);
   for(const tick of batches.flatMap(b=>b.ticks)){if(spaces.includes('2d' as never))assert.equal(tick.world.transform_computations,0);if(spaces.includes('3d' as never))assert.equal(tick.world.transform3d_computations,0)}
   for(const field of ['index2d_updates','index3d_updates','index2d_refits','index3d_refits','index2d_rotations','index3d_rotations'])assert.equal(stable.spatial_work[field],first.spatial_work[field],field);
   assert.equal(stable.spatial_work.query_calls-first.spatial_work.query_calls,64*2*spaces.length);
   return {objects:512,staticTicks:64,rebuildMatches:true,transformRecomputations:0,indexMaintenance:0,queryCalls:64*2*spaces.length};
  }finally{await rebuilt?.close();await session.close()}
 });
 await check(preset+'-ordinary-no-history-worker-and-player',async()=>{
  const session=await installed.NativeProjectSession.open(root,exe,{observeSdkAccess:true,observeSdkSpatial:true});
  try{const warm=await session.advance([[],[],[],[]]),batches=[];for(let i=0;i<8;i++)batches.push(await session.advance(Array.from({length:8},()=>[])));const steady=batches.at(-1)!;record(preset+'-default',{warm,batches});assert.equal(warm.failure,null);assert(batches.every(b=>b.failure===null));assert.equal(steady.world_work.full_world_snapshots,warm.world_work.full_world_snapshots);for(const field of ['index2d_updates','index3d_updates','index2d_refits','index3d_refits'])assert.equal(steady.spatial_work[field],warm.spatial_work[field]);}
  finally{await session.close()}
  const commands=new installed.StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:exe,playerExecutablePath:player});
  try{const start=await commands.executeAsync('runtime.start',{ticks:4,continuous:false});assert.equal(start.runtime!.status,'paused');assert.equal(start.runtime!.tick,4);record(preset+'-worker',(await commands.executeAsync('runtime.read_trace',{})).data)}finally{await commands.executeAsync('runtime.stop',{});commands.dispose();await installed.NativeSessionHost.shutdownIdleWorkers()}
  const prepared=installed.prepareNativePlayerPackage(root,{id:project.manifest.id,name:preset,version:'1'},project.manifest.entry.scene,'0.4.0-preview.1');const packagePath=record(preset+'-package',prepared.payload);const run=spawnSync(player,['--package',packagePath,'--verify'],{encoding:'utf8',timeout:30000,windowsHide:true});record(preset+'-player',{exit:run.status,stdout:run.stdout,stderr:run.stderr});assert.equal(run.status,0,run.stderr);assert.equal(JSON.parse(run.stdout).ticksExecuted,3);return {workerTicks:4,playerTicks:3,defaultStaticTicks:64,fullWorldSnapshotIncrease:0};
 });
 manager.closeProject();
}
const changedInputs=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h);const status=cases.every(c=>c.status==='PASS')&&!changedInputs.length?'PASS':'FAIL';
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'engine-spatial-propagation/1',task:'N03-02',status,cases,hashes,changedInputs,artifactHashes:Object.fromEntries(artifacts.map(p=>[p,hashFile(p)])),rust:rust.report,performanceQualification:'NOT_RUN'},null,2));console.log(JSON.stringify({out,status,cases}));assert.equal(status,'PASS');
