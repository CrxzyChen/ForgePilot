import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {ModelImportPreviewRequests} from '../../studio/electron/model-import-preview-requests.ts';
import {AnimationResourceLoader,type AnimationResourceTarget,type AnimationResourceState} from '../../studio/electron/renderer/animation-resource-loader.ts';
import {isOwnedControllerPresentationResource} from '../../studio/electron/renderer/native-controller-presentation-resource.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {verifyModelQueryReceipt} from '../../studio/model/model-query-receipt.ts';
import {runEngineGate} from './evidence.ts';
import {createControllerAlternateSceneFixture} from './controller-alternate-scene-fixture.ts';
mkdirSync('artifacts/engine-functional/r15-controller-studio-resources',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-studio-resources/run-')),files:string[]=[],runtime=resolve('target/debug/game-runtime.exe');
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-studio-resources.ts','studio/model/model-import-preview-worker.ts'],
  bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:'unused-controller-cold-evidence',metafile:true,logLevel:'silent'});
let f:ReturnType<typeof createControllerProjectFixture>,targets:AnimationResourceTarget[],data:Awaited<ReturnType<StudioCommandRegistry['readAnimationResourcePreview']>>[];
await runEngineGate('R15','r15-render-animation/1','controller-studio-resources','ACTUAL_COLD_WORKER_AND_NORMAL_LOADER_PARTIAL_VIEWPORT_NOT_ACCEPTED',[
  {id:'actual-normal-owner-resource-workers-seven-file-closure-four384corner-geometry-and-private-resident-plans',async run(){
    f=createControllerProjectFixture(out);const host=await NativeProjectSession.open(f.root,runtime,{render:true});
    try{const frame=host.renderSnapshot(1,0)!;targets=f.definition.controllerResources!.parts.map(p=>({resourceId:p.resource,expectedArtifactHash:p.sourceHash,
      binding:frame.payload.drawables.find(d=>d.asset?.id===p.resource)!.animation!,controller:frame.payload.controller!.catalog}));}
    finally{await host.close();}
    const owner=new StudioCommandRegistry({projectRoot:f.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe')},'memory');
    data=[];
    try{for(const [i,target] of targets.entries()){
      const result=await new ModelImportPreviewRequests().animationResource(owner,{...target,requestId:'controller-cold-'+i,
        expectedSourceHash:target.binding.schemaVersion==='1.9.0'?target.binding.sourceHash!:'invalid'},()=>true);
      assert.equal(result.controller!.version,'native-controller-resource-preview/1');assert.equal(result.controller!.actorIds.length,32);
      assert.equal(result.parts.length,1);assert.equal(result.parts[0]!.vertexCount,384);assert.equal(result.controller!.guards.length,7);
      assert.equal(result.guards.length,9);assert(result.controller!.guards.every(g=>result.guards.some(row=>row.path===g.path&&row.sha256===g.sha256)));
      await verifyModelQueryReceipt(f.root,result.guards);data.push(result);
    }
    const ready:AnimationResourceState[]=await new Promise((accept,reject)=>{
      let loader:AnimationResourceLoader;
      const timeout=setTimeout(()=>{loader?.dispose();reject(Error('Normal resource loader timed out'));},30000);
      loader=new AnimationResourceLoader({readSource:async p=>owner.readText(p),load:r=>owner.readAnimationResourcePreview(r),cancel:()=>{}},states=>{
        if(states.some(s=>s.status==='error')){clearTimeout(timeout);loader.dispose();reject(Error(JSON.stringify(states.map(s=>s.message))));}
        else if(states.length===4&&states.every(s=>s.status==='ready')){clearTimeout(timeout);loader.dispose();accept(states);}
      });loader.setTargets(targets);
    });
    for(const state of ready){assert(state.controllerPresentation);assert(isOwnedControllerPresentationResource(state.controllerPresentation));
      assert.equal(state.controllerPresentation.palette.report().compatibleGroups,1);assert.equal(state.controllerPresentation.morph.deltas.length,384*24);}
    const raw=join(out,'resources.json');writeFileSync(raw,JSON.stringify({targets,data:data.map(d=>({...d,parts:d.parts.map(p=>({...p,vertexBytes:[...p.vertexBytes]}))}))},null,2));files.push(raw);
    return{raw,actualWorkers:8,parts:4,semanticCorners:1536,ownedResidentPlans:4,resourceFiles:7,metadataFiles:2,totalDependencyFiles:9,normalViewport:'NOT_RUN'};
    }finally{owner.dispose();files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));}
  }},
  {id:'actual-controller-cold-worker-foreign-pins-and-current-seven-file-receipt-drift-reject',async run(){
    const owner=new StudioCommandRegistry({projectRoot:f.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe')},'memory');
    let negatives=0;try{
      for(let mode=0;mode<4;mode++){
        const target=structuredClone(targets[0]!);if(mode===0)target.controller!.morphHash='a'.repeat(64);
        if(mode===1)target.controller!.controllerPath='../outside.json';if(mode===2)target.resourceId=targets[1]!.resourceId;
        if(mode===3)target.controller!.parts[3]!.cornerCount=383 as 384;
        await assert.rejects(()=>owner.readAnimationResourcePreview({...target,requestId:'controller-negative-'+mode,
          expectedSourceHash:targets[0]!.binding.schemaVersion==='1.9.0'?targets[0]!.binding.sourceHash!:'invalid'}));negatives++;
      }
      for(const guard of data[0]!.guards){const path=join(f.root,guard.path),bytes=readFileSync(path);
        try{writeFileSync(path,Buffer.concat([bytes,Buffer.from(' ')]));await assert.rejects(()=>verifyModelQueryReceipt(f.root,data[0]!.guards));negatives++;}
        finally{writeFileSync(path,bytes);}
      }
      return{actualWorkerNegatives:4,receiptDriftNegatives:data[0]!.guards.length,total:negatives};
    }finally{owner.dispose();}
  }},
  {id:'normal-loader-undeclared-foreign-controller-and-cancelled-late-worker-results-do-not-publish',async run(){
    let lateResolve:((v:typeof data[number])=>void)|undefined,states:AnimationResourceState[]=[],loads=0;
    const loader=new AnimationResourceLoader({readSource:async()=>({hash:data[0]!.sourceHash}),
      load:()=>{loads++;return new Promise(r=>{lateResolve=r;});},cancel:()=>{}},s=>{states=s;});
    loader.setTargets([targets[0]!]);await new Promise(r=>setImmediate(r));assert.equal(loads,1);assert(lateResolve);
    loader.setTargets([]);lateResolve!({...data[0]!});await new Promise(r=>setImmediate(r));assert.deepEqual(states,[]);loader.dispose();
    for(const declared of [false,true]){
      const target={...targets[0]!};if(!declared)delete target.controller;
      const received=structuredClone(data[0]!);if(declared)received.controller!.catalog.morphHash='a'.repeat(64);
      await new Promise<void>((accept,reject)=>{
        let l:AnimationResourceLoader;const timer=setTimeout(()=>{l.dispose();reject(Error('Negative loader timed out'));},30000);
        l=new AnimationResourceLoader({readSource:async()=>({hash:received.sourceHash}),load:async r=>({...received,requestId:r.requestId}),cancel:()=>{}},s=>{
          if(s.some(v=>v.status==='ready')){clearTimeout(timer);l.dispose();reject(Error('Invalid controller published'));}
          if(s.some(v=>v.status==='error')){assert(s.every(v=>!v.data&&!v.controllerPresentation));clearTimeout(timer);l.dispose();accept();}
        });l.setTargets([target]);
      });
    }
    return{lateCancelledResult:'DISCARDED',undeclaredController:'REJECTED',foreignCatalog:'REJECTED'};
  }},
  {id:'actual-cold-worker-resolves-full-controller-from-fixed-alternate-scene-catalog-with-basic-default',async run(){
    const f=createControllerAlternateSceneFixture(out),host=await NativeProjectSession.open(f.root,runtime,{render:true,manifestPath:'scripts/controller-runtime.json'});
    let target:AnimationResourceTarget;
    try{const frame=host.renderSnapshot(1,0)!,p=frame.payload.controller!.catalog.parts[0]!;
      target={resourceId:p.resource,expectedArtifactHash:p.sourceHash,binding:frame.payload.drawables.find(d=>d.asset?.id===p.resource)!.animation!,controller:frame.payload.controller!.catalog};
    }finally{await host.close();}
    const owner=new StudioCommandRegistry({projectRoot:f.root,kernelCliPath:resolve('target/debug/kernelctl.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe')},'memory');
    try{const data=await owner.readAnimationResourcePreview({...target!,requestId:'controller-alternate-scene',expectedSourceHash:target!.binding.schemaVersion==='1.9.0'?target!.binding.sourceHash!:'invalid'});
      assert.equal(data.controller!.catalog.controllerHash,target!.controller!.controllerHash);assert.equal(data.controller!.actorIds.length,32);
      await verifyModelQueryReceipt(f.root,data.guards);files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
      return{actualWorker:true,scene:'scene:r15-controller-alternate',actorIds:32,defaultScene:'BASIC2',currentReceiptVerified:true};
    }finally{owner.dispose();}
  }}
],[...Object.keys(deps.metafile!.inputs),runtime,'target/debug/ai-game-player.exe','docs/design/R15-CONTROLLER-STUDIO-HOST-CONTRACT.json'],()=>files);
