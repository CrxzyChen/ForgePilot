import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {join} from 'node:path';
import map from '../../docs/design/R15-RENDER-ACCEPTANCE-MAP.json' with {type:'json'};
import contract from '../../docs/design/R15-RENDER-ANIMATION-CONTRACT.json' with {type:'json'};
import {hashFile,runEngineGate} from './evidence.ts';
import {verifyEngineReceipt,type EngineReceipt} from './engine-receipt.ts';

// The newest attempt wins, including a newer failure. No searching backwards
// for a convenient PASS, no baseline reruns, and no inferred case coverage.
const paths=new Map<string,string>(),loaded=new Map<string,EngineReceipt>();
for(const task of Object.keys(map.proofs)){
  const root=join('artifacts/engine-functional/R15',task);
  const pathsForTask=readdirSync(root).map(n=>join(root,n,'result.json')).filter(existsSync)
    .sort((a,b)=>statSync(b).mtimeMs-statSync(a).mtimeMs);
  assert(pathsForTask.length,'Missing proof '+task);paths.set(task,pathsForTask[0]!);
}
const currentHash=new Map<string,string>();
function digest(path:string){let value=currentHash.get(path);if(value===undefined){value=hashFile(path);currentHash.set(path,value);}return value;}
function current(task:keyof typeof map.proofs){
  if(loaded.has(task))return loaded.get(task)!;
  const path=paths.get(task)!,r=JSON.parse(readFileSync(path,'utf8')) as EngineReceipt;
  assert.equal(r.task,task);assert.equal(r.identity,contract.identity);assert.equal(r.status,'PASS');
  assert.equal(r.cases.length,map.proofs[task]);assert.equal(new Set(r.cases.map(c=>c.id)).size,r.cases.length);
  assert(r.cases.every(c=>c.status==='PASS'));assert.deepEqual(r.failures,[]);assert.deepEqual(r.skips,[]);assert.deepEqual(r.changedInputs,[]);
  assert.notEqual(r.scope,'BASELINE');assert(Object.keys(r.hashes).length>0);
  for(const[file,hash]of Object.entries({...r.hashes,...r.artifactHashes}))assert.equal(digest(file),hash,'Stale or changed proof '+task+': '+file);
  loaded.set(task,r);return r;
}
const details=(task:keyof typeof map.proofs,index=0)=>current(task).cases[index]!.details as Record<string,any>;
const references=(tasks:Array<keyof typeof map.proofs>)=>tasks.map(task=>({task,report:paths.get(task),cases:current(task).cases.map(c=>c.id)}));
function pixels(rows:any[]){assert(rows.length>0);for(const row of rows){assert(Number.isFinite(row.rmse)&&row.rmse<=contract.budgets.pixelComparison.channelRmseMax);assert(Number.isFinite(row.foregroundRmse)&&row.foregroundRmse<=8);const large=row.largeFraction??row.largeDifferenceFraction;assert(Number.isFinite(large)&&large<=.02);assert(Number.isFinite(row.silhouetteIou)&&row.silhouetteIou>=.98);}}
const prerequisites=['P81-01','P81-02'].map(task=>{
  const root=join('artifacts/engine-functional/R15',task);
  return readdirSync(root).map(n=>join(root,n,'result.json')).filter(existsSync).sort((a,b)=>statSync(b).mtimeMs-statSync(a).mtimeMs)[0]!;
});
const selectedPaths=[...paths.values()];
const productionInputs=[...new Set(selectedPaths.flatMap(path=>
  Object.keys((JSON.parse(readFileSync(path,'utf8')) as EngineReceipt).hashes)))];
await runEngineGate('R15',contract.identity,'P82-01','IMPLEMENTATION',[
  {id:'P82-01-C1',run(){
    for(const path of prerequisites)verifyEngineReceipt(path,contract.identity);
    const sprite=details('sprite-source-gpu');assert.equal(sprite.sprites,64);assert.equal(sprite.studioCaptures,6);assert.equal(sprite.actualPlayerSurfaceFrames,18);assert.deepEqual(sprite.resolution,[1280,720]);pixels(sprite.comparisons);
    const full=details('selected-full-camera');assert.equal(full.staticMeshes,512);assert.equal(full.actors,32);assert.equal(full.partsPerActor,4);assert.equal(full.actualSdkTicks,156);assert.equal(full.studioWindowCaptures,3);pixels(full.parity);
    const features=current('material-features').cases.map(c=>c.details as Record<string,any>);
    assert.deepEqual(features.map(d=>d.feature),['imported','mirror','mask-shadow','toon-bands','mr-channels']);assert.equal(features.reduce((n,d)=>n+d.actualSdkTicks,0),34);for(const d of features)pixels(d.comparisons);
    pixels(details('material-image-delivery',1).comparisons);
    const linear=details('linear-frame-delivery');assert.equal(linear.sourceDrawables,512);assert.equal(linear.work[0].mainSubmissions,34);assert.equal(linear.work[1].mainSubmissions,512);pixels(linear.comparisons);
    const shadow=details('linear-frame-delivery',1);pixels(shadow.comparisons);assert(shadow.shadowIou>=.95);
    return {proofs:references(['sprite-source-gpu','selected-full-camera','material-features','material-image-delivery','linear-frame-delivery']),scope:map.cases['P82-01-C1'],controller3:'UNAVAILABLE_NOT_THIS_RENDER_CASE'};
  }},
  {id:'P82-01-C2',run(){
    const tasks=['render-policy','material-delivery','camera-delivery','point-light-delivery','sprite-delivery','shape-admission'] as const;for(const task of tasks)current(task);
    assert(details('material-delivery',1).negativeSourceProjects>0);assert.equal(details('material-delivery',3).continuation,'REJECTED');assert.equal(details('material-delivery',3).childProcesses,0);
    const image=details('material-image-delivery');assert.equal(image.malformedDetachedImageReferences,6);assert.equal(image.matchingFutureTicks,4);
    return {proofs:references([...tasks,'material-image-delivery']),scope:map.cases['P82-01-C2'],rollback:'No solver/VM/GPU/external-I/O rollback claim'};
  }},
  {id:'P82-01-C3',run(){
    const full=details('selected-full-camera');assert.equal(full.stableTrackedGpuWork,0);assert.equal(full.finalOwnedGpuObjectsIncludingShaders,0);
    const images=details('material-image-delivery',1);assert.equal(images.unchangedGpuAllocationsAndUploads,0);assert.equal(images.ownedGpuHandlesAfterUnmount,0);assert.equal(images.realModelWorkerReads,1);
    const local=details('material-delivery');assert(local.unchangedRootDrawable);assert.equal(local.sourceFields,10);
    const device=details('studio-device-query-lifecycle');assert.equal(device.fullTopology,640);assert.equal(device.lifecycle.stages.length,7);assert.equal(device.ownedGpuObjectsAfterUnmount,0);assert(device.restoredRmse<=8&&device.largeErrorFraction<=.02);assert(device.lifecycle.queryDevice.before.pending>0);assert.equal(device.lifecycle.queryDevice.afterRestoreOwnedQueries,0);
    current('studio-gpu-timer-default');
    return {proofs:references(['selected-full-camera','material-image-delivery','material-delivery','studio-device-query-lifecycle','studio-gpu-timer-default']),scope:map.cases['P82-01-C3'],deviceScope:'Actual WebGL loss/restore and window/pointer cases; held availability is injected, not physical hardware failure qualification'};
  }},
  {id:'P82-01-C4',run(){
    const studio=details('studio-frame-after').measurements;assert.equal(studio.length,3);
    for(const row of studio){assert.equal(row.warmFrames,120);assert.equal(row.measuredFrames,600);assert(row.frameHandlerP95Ms<=16.7);assert.equal(row.frameHandlerBudget,'PASS');assert.equal(row.finalAnimationWork.cadence.residentActors,32);assert.equal(row.ownedGpuObjectsAfterUnmount,0);}
    const gpu=details('studio-gpu-pass-after').measurements;assert.equal(gpu.length,3);for(const row of gpu){assert.equal(row.gpuWarmSamples,120);assert.equal(row.gpuMeasuredSamples,600);assert.equal(row.positiveGpuSamples,600);assert(row.mainGpuP95Ms<=8);assert.equal(row.mainGpuBudget,'PASS');}
    const player=details('selected-release-frames').measurements;assert.equal(player.length,3);for(const row of player){assert.equal(row.measuredFrames,600);assert(row.frameHandlerP95Ms<=16.7&&row.gpuMainPassP95Ms<=8);assert.equal(row.frameProcessingBudget,'PASS');assert.equal(row.gpuMainPassBudget,'PASS');}
    const sprites=details('studio-sprite-frames').measurements;assert.equal(sprites.length,6);for(const row of sprites){assert.equal(row.measuredFrames,600);if(row.gpu){assert(row.gpuPassP95Ms<=8);assert.equal(row.gpuBudget,'PASS');}else{assert(row.cpuHandlerP95Ms<=16.7);assert.equal(row.cpuBudget,'PASS');}}
    const playerSprites=details('player-sprite-frames');assert.equal(playerSprites.allObservedFrameBudgetsPass,true);assert.equal(playerSprites.measurements.length,3);
    const studioLod=details('studio-selected-full-cadence');assert.equal(studioLod.actualFreshAuthoritativeSdkTicks,176);assert.equal(studioLod.ordinaryEngineViewportCaptures,27);assert.equal(studioLod.finalOwnedGpuObjectsIncludingShaders,0);
    const nativeLod=current('player-full-cadence').cases.map(c=>c.details as Record<string,any>);assert.deepEqual(nativeLod.map(d=>d.cadence),[1,2,4]);for(const d of nativeLod){assert.equal(d.actors,32);assert.equal(d.fullTopology,640);assert.equal(d.authoritativeTargetTick,96);assert.equal(d.work.actorsConsidered,98*32);}
    return {proofs:references(['studio-frame-after','studio-gpu-pass-after','selected-release-frames','studio-sprite-frames','player-sprite-frames','studio-selected-full-cadence','player-full-cadence']),scope:map.cases['P82-01-C4'],laterGates:map.laterGates,budgets:{cpuHandlerP95Ms:16.7,mainGpuP95Ms:8},qualification:'Rendering implementation and declared per-pass processing only; not whole R15 or advanced animation journey'};
  }}
],['scripts/engine/check-p82-render.ts','scripts/engine/engine-receipt.ts','docs/design/R15-RENDER-ACCEPTANCE-MAP.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json',...prerequisites,...selectedPaths,...productionInputs],()=>[...new Set([...loaded.values()].flatMap(r=>Object.keys(r.artifactHashes)))]);
