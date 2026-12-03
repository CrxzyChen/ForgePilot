import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {Ajv2020} from 'ajv/dist/2020.js';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {copyNativeControllerResourceCatalog} from '../../studio/resource-validation/native-controller-render.ts';
import {buildAnimationResourcePreview} from '../../studio/animation/animation-resource-preview.ts';
import {buildModelResourcePreview} from '../../studio/model/model-resource-preview.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {PlayerSaveStore} from '../../studio/runtime-host/player-save-store.ts';
import {captureControllerViewport} from '../fixtures/controller-viewport-capture.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {rustInputs} from '../r10/architecture-rust-regression.ts';
import {runEngineGate,hashFile} from './evidence.ts';
import {controllerCanonical,controllerSha} from './controller-project-resource-fixture.ts';
mkdirSync('artifacts/engine-functional/r15-controller-partition',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-partition/run-')),files:string[]=[],player=resolve('target/debug/ai-game-player.exe');
const deps=await build({entryPoints:['scripts/engine/check-r15-controller-partition.ts','studio/electron/renderer/EngineViewport.tsx','studio/model/model-import-preview-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',outdir:'unused-partition-deps',write:false,metafile:true,logLevel:'silent'});
const variants:any[]=[];
const validate=new Ajv2020({strict:false,allErrors:true}).compile(JSON.parse(readFileSync('schemas/runtime-projection.schema.json','utf8')));
const save=(name:string,value:unknown)=>{const path=join(out,name);mkdirSync(join(path,'..'),{recursive:true});writeFileSync(path,JSON.stringify(value));files.push(path);return path;};
function run(name:string,path:string,args:string[],timeout=180000){const c=spawnSync(player,['--package',path,...args],{encoding:'utf8',windowsHide:true,timeout,maxBuffer:8*1024*1024});const raw=save(name+'.process.json',{exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr});assert(!c.error,c.error?.message);assert.equal(c.status,0,c.stdout+c.stderr);return{c,raw};}
const semanticPose=(actors:any[])=>actors.map(p=>{const row=structuredClone(p);delete row.sourceHash;delete row.deformation.constraintHash;delete row.deformation.morphHash;delete row.deformation.morphBaseHash;
 row.nodeWorlds=Object.values(row.nodeWorlds).map(v=>JSON.stringify(v)).sort();row.poses={bones:Object.fromEntries(Object.entries(row.poses).filter(([id])=>id.startsWith('bone:'))),nodes:Object.entries(row.poses).filter(([id])=>id.startsWith('node:')).map(([,v])=>JSON.stringify(v)).sort()};return row;});
await runEngineGate('R15','r15-render-animation/1','controller-partition','ACTUAL_ONE_FOUR_FULL_TOPOLOGY_COMPONENTS_PARENT_PERFORMANCE_NOT_QUALIFIED',[
 {id:'explicit-content2-single1536-and-current-content1-four384-normal-compiler-actual-topology-strict-negatives',run(){
  let rejected=0;
  for(const parts of [1,4] as const){const f=createControllerProjectFixture(join(out,'fixture-'+parts),parts),catalog=f.definition.controllerResources!;
   assert.equal(catalog.version,parts===1?'native-controller-resources/2':'native-controller-resources/1');assert.equal(catalog.parts.length,parts);assert.equal(f.definition.command.animation!.skins!.length,32*parts);
   const compiled=prepareNativePlayerPackage(f.root,{id:'fixture:r15-partition',name:'Controller partition',version:'1'},f.manifest.scene,'functional-r15');
   assert.equal(compiled.payload.sdkVersion,'game-sdk/2');assert.equal(compiled.payload.runtime.native.version,'native-player/13');assert.equal(compiled.animationClosure.files.length,parts===1?4:7);
   const path=join(f.root,'partition.json');writeFileSync(path,JSON.stringify(compiled.payload));
   const inputs=catalog.parts.map((p,i)=>{assert.equal(p.firstCorner,i*1536/parts);assert.equal(p.cornerCount,1536/parts);
    const binding={schemaVersion:'1.9.0',descriptorPath:null,sourcePath:p.animationPath,sourceHash:p.animationHash,skinId:p.skinId,state:{schemaVersion:'1.0.0',instanceId:f.document.runtimeSource.bindings[0]!.id,animationId:f.source.animationId,clipId:'clip:idle',anchorTick:0,positionTick:0,simulationTicksPerSecond:60,speed:{numerator:1,denominator:1},playing:true,loop:true}};
    const input={projectRoot:f.root,inspectorExecutable:player,resourceId:p.resource,expectedArtifactHash:p.sourceHash};
    const skin=buildAnimationResourcePreview({...input,requestId:'partition-skin-'+i,kind:'animation-resource-preview',expectedSourceHash:p.animationHash,binding} as any);
    const model=buildModelResourcePreview({...input,requestId:'partition-model-'+i,kind:'resource-preview'});
    assert.equal(skin.parts.length,1);assert.equal(skin.parts[0]!.vertexCount,p.cornerCount);const mesh=model.preview.draw.geometry.meshes[0]!;
    return{vertices:skin.parts[0]!.vertexBytes,uvs:mesh.indices.flatMap(index=>[mesh.uvs[index*2]!,mesh.uvs[index*2+1]!])};
   });
   const packed=Buffer.concat(inputs.map(v=>Buffer.from(v.vertices)));assert.equal(packed.length,1536*128);
   variants.push({f,catalog,path,packed,uvs:inputs.flatMap(v=>v.uvs)});
   for(const mutate of [
    (c:any)=>{c.version='native-controller-resources/unknown'},(c:any)=>{c.parts[0].firstCorner=1},(c:any)=>{c.parts[0].cornerCount=parts===1?384:1536},
    (c:any)=>{c.parts[0].sourceHash='bad'},(c:any)=>{c.parts[0].privateIndex=0},
    ...[0,2,3,5].map(count=>(c:any)=>{c.version='native-controller-resources/2';c.parts=Array.from({length:count},()=>structuredClone(c.parts[0]));}),
    ...(parts===1?[(c:any)=>{c.version='native-controller-resources/1'}]:[(c:any)=>{c.parts[3].skinId=c.parts[0].skinId}])
   ]){const c=structuredClone(catalog);mutate(c);assert.throws(()=>copyNativeControllerResourceCatalog(c));const bad=structuredClone(compiled.payload);bad.runtime.native.controller!.catalog=c;const badPath=save('bad-'+parts+'-'+rejected+'.json',bad);runReject(badPath);rejected++;}
   const baseText=readFileSync(join(f.root,'animations/controller-base.json'),'utf8'),docText=f.documentText;
   for(const version of ['native-controller-morph-base/unknown',...(parts===1?['native-controller-morph-base/1']:[])]){
    const base={...f.base,version},text=JSON.stringify(base),doc=structuredClone(f.document);doc.base.hash=controllerSha(text);doc.runtimeSource.deformations.morph.baseSourceHash=doc.base.hash;
    f.put('animations/controller-base.json',text);const docWire=JSON.stringify(doc);f.put('animations/controllers.json',docWire);f.put('scripts/runtime.json',{...f.manifest,animation:{...f.manifest.animation,controllerHash:controllerSha(docWire)}});
    assert.throws(()=>prepareNativeProjectDefinition(f.root),(e:any)=>e.code==='NATIVE_CONTROLLER_RESOURCE_INVALID');rejected++;
   }
   f.put('animations/controller-base.json',baseText);f.put('animations/controllers.json',docText);f.put('scripts/runtime.json',f.manifest);
   assert.deepEqual(prepareNativeProjectDefinition(f.root).controllerResources,catalog);
  }
  // Export assigns source-dependent semantic IDs and orders triangles by them.
  // Match complete oriented triangles, including UVs and all skin influences;
  // this preserves topology and winding, rather than merely matching positions.
  const key=(v:any,i:number)=>v.packed.subarray(i*128,(i+1)*128).toString('hex')+JSON.stringify(v.uvs.slice(i*2,i*2+2));
  const triangles=new Map<string,number[]>();for(let i=0;i<1536;i+=3){const keys=[0,1,2].map(j=>key(variants[1],i+j)),rotation=[0,1,2].sort((a,b)=>keys[a]!.localeCompare(keys[b]!))[0]!,signature=[0,1,2].map(j=>keys[(rotation+j)%3]).join('|');assert(!triangles.has(signature),'Non-unique oriented triangle');triangles.set(signature,[0,1,2].map(j=>i+(rotation+j)%3));}
  const mapping:number[]=[];for(let i=0;i<1536;i+=3){const keys=[0,1,2].map(j=>key(variants[0],i+j)),rotation=[0,1,2].sort((a,b)=>keys[a]!.localeCompare(keys[b]!))[0]!,signature=[0,1,2].map(j=>keys[(rotation+j)%3]).join('|'),matched=triangles.get(signature);assert(matched,'Material partition changed oriented triangle/UV/skin topology');for(let j=0;j<3;j++)mapping[i+(rotation+j)%3]=matched[j]!;triangles.delete(signature);}assert.equal(triangles.size,0);assert.equal(new Set(mapping).size,1536);
  variants[0].cornerMapping=mapping;save('one-to-four-oriented-corner-mapping.json',mapping);
  // Preserve the original four-part morph fixture. Translate its authored sparse
  // deltas through the proven triangle bijection into the one-part semantic IDs.
  const one=variants[0],four=variants[1],doc=structuredClone(one.f.document),oneIds=doc.runtimeSource.deformations.morph.cornerIds,fourProfile=four.f.document.runtimeSource.deformations.morph;
  doc.runtimeSource.deformations.morph.targets=fourProfile.targets.map((t:any)=>{const deltas=new Map(t.deltas.map((d:any)=>[d.vertexId,d]));return{...t,deltas:oneIds.flatMap((id:string,i:number)=>{const delta:any=deltas.get(fourProfile.cornerIds[mapping[i]!]!);return delta?[{...delta,vertexId:id}]:[]})};});
  const text=JSON.stringify(doc,null,2)+'\n';one.f.put('animations/controllers.json',text);one.f.document=doc;one.f.documentText=text;one.f.manifest.animation.controllerHash=controllerSha(text);one.f.put('scripts/runtime.json',one.f.manifest);one.f.definition=prepareNativeProjectDefinition(one.f.root);one.catalog=one.f.definition.controllerResources!;
  const compiled=prepareNativePlayerPackage(one.f.root,{id:'fixture:r15-partition',name:'Controller partition',version:'1'},one.f.manifest.scene,'functional-r15');writeFileSync(one.path,JSON.stringify(compiled.payload));
  return{actualCornersPerActor:1536,actors:32,actualFlattenedFields:1536*32,totalCornerWork:49152,rejected,compiler:'NORMAL_INSTALLED_13',parentPerformance:'NOT_RUN'};
 }},
 {id:'same600-authoritative-journey-full480physics-restore-normal-studio-workers-and-player-one-four-raw-frames',async run(){
  assert.equal(variants.length,2);const epochs=[0,121,135,241,300,301,331,421,480,600];
  for(const v of variants){const {f,catalog,path}=v,parts=catalog.parts.length,host=await NativeProjectSession.open(f.root,resolve('target/debug/game-runtime.exe'),{render:true}),snapshots:any[]=[];let sequence=0;
   try{snapshots.push(host.renderSnapshot(1,sequence++)!);for(let tick=0;tick<600;tick++){
    if(tick===480){const before=host.renderSnapshot(1,sequence++)!,store=new PlayerSaveStore(join(out,'saves-'+parts),'r15-partition');assert.equal((await host.savePersistent(store,'complete')).status,'saved');await host.advance([[],[]]);assert.equal(host.tick,482);assert.equal((await host.loadPersistent(store,'complete')).status,'loaded');assert.equal(host.tick,480);const after=host.renderSnapshot(1,sequence++)!;assert.notEqual(before.sessionId,after.sessionId);assert.deepEqual(after.payload.controller!.observation.actors,before.payload.controller!.observation.actors);v.restore={oldSession:before.sessionId,newSession:after.sessionId,tick:480,extraTicks:2};}
    const receipt=await host.advance([[]]);assert.equal(receipt.failure,null);if(epochs.includes(tick+1))snapshots.push(host.renderSnapshot(1,sequence++)!);
   }}finally{await host.close();}
   assert.deepEqual(snapshots.map(s=>s.tick),epochs);assert(snapshots.every(s=>s.payload.controller.observation.actors.length===32));for(const s of snapshots)assert(validate(s),JSON.stringify(validate.errors));v.snapshots=snapshots;save('journey-'+parts+'.json',{snapshots,restore:v.restore});
   const dir=join(out,'studio-'+parts);mkdirSync(dir,{recursive:true});const raw=await captureControllerViewport(dir,f.root,snapshots,files,true,false,'cpu'),studio=JSON.parse(readFileSync(raw,'utf8'));v.studio=studio;
   assert.equal(studio.samples.length,10);assert.equal(new Set(snapshots.map(s=>s.sessionId)).size,2);assert.equal(studio.responses.length,parts*2,'Two actual session scopes each admit their cold parts');assert(studio.responses.every((r:any)=>r.controller==='native-controller-resource-preview/1'));
   for(const s of studio.samples){assert.equal(s.selected.gpu.residentInputKernels,parts);assert.equal(s.selected.gpu.residentDrawables,32*parts);assert.equal(s.selected.actors.length,32);assert.equal(s.selected.cadence.pendingActors,0);assert.equal(s.visibility.mainCandidates,512+32*parts);}
   assert.deepEqual(studio.stable.before.work,studio.stable.after.work);assert.deepEqual(studio.before,studio.after);assert(studio.lifecycle.device.actualDeviceLost&&studio.lifecycle.device.actualDeviceRestored);assert.deepEqual(readFileSync(join(dir,'before-device.png')),readFileSync(join(dir,'after-device.png')));assert.deepEqual(studio.lifecycle.beforeCalls,studio.lifecycle.afterCalls);assert.equal(studio.release.owned,0);assert(studio.frameProfile.rows.length>0);assert.equal(studio.frameProfile.queryWork.created,0);
   const png=join(out,'player-'+parts+'.png'),{c,raw:process}=run('player-'+parts,path,['--smoke','10','--smoke-tick','600','--smoke-capture',png,'--native-debug-controls']);const playerReceipt=JSON.parse(c.stdout);save('player-'+parts+'.json',playerReceipt);files.push(png);
   assert.equal(playerReceipt.ticksExecuted,600);assert.equal(playerReceipt.drawableCount,512+32*parts);const construction=playerReceipt.controllerWindowConstruction;assert.equal(construction.resources.actualMeshReads,parts);assert.equal(construction.presentation.work.coldVertexUploads,parts);assert.equal(construction.presentation.work.hotVertexUploads,0);assert.equal(construction.residentOutputsAfterClose,0);assert(construction.passes.mainSubmissions>0&&construction.passes.shadowSubmissions>0);
   v.player=construction;v.playerRaw=process;files.push(...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  }
  for(let i=0;i<epochs.length;i++)assert.deepEqual(semanticPose(variants[0].snapshots[i].payload.controller.observation.actors),semanticPose(variants[1].snapshots[i].payload.controller.observation.actors),'Partition multiplied or altered authoritative pose/root/socket state');
  return{variants:variants.map(v=>({parts:v.catalog.parts.length,sourceTicks:600,restore:v.restore,studioFrames:v.studio.frameProfile.rows.length,rawCpuRows:v.studio.frameProfile.rows,player:v.player,playerRaw:v.playerRaw})),scope:'Same authoritative journey and full physical480restore, actual normal hosts/cold workers/device restoration. Short diagnostic raw frame samples only;720x3CPU/RSS/input whole qualification NOT_RUN.',formalP82_02:'NOT_RUN'};
 }},
 {id:'actual-resident-one-four-same49152-corners-ten-full-and27cadence-epochs-no-material-multiplied-decision-palette',run(){
  assert.equal(variants.length,2);
  for(const v of variants){const parts=v.catalog.parts.length,request=save('resident-request-'+parts+'.json',{ticks:600}),output=join(out,'resident-'+parts+'.json');run('resident-'+parts,v.path,['--observe-controller-residency',output,'--request',request]);files.push(output);v.resident=JSON.parse(readFileSync(output,'utf8'));const r=v.resident;
   assert.equal(r.parts,parts);assert.equal(r.actors,32);assert.equal(r.rows.length,10);assert.equal(r.cadenceRows.length,27);assert.equal(r.work.publications,37);assert.equal(r.work.holds,10);assert.equal(r.work.coldVertexUploads,parts);assert.equal(r.work.hotVertexUploads,0);assert.equal(r.work.partDeformations,r.work.paletteUpdates*parts);assert.equal(r.work.nativePacks,r.work.partDeformations);assert.equal(r.work.weightUpdates,r.work.paletteUpdates);assert.equal(r.negativeCases.length,5);assert(r.negativeCases[4].actualPriorGpuBytesUnchanged);assert(r.ownerReleased);assert.notEqual(r.adapter.deviceType,'Cpu');
   for(const row of [...r.rows,...r.cadenceRows]){const path=join(out,row.binary);assert.equal(hashFile(path),row.binaryHash);files.push(path);}
  }
  const one=variants[0].resident,four=variants[1].resident;assert.deepEqual(one.cadenceWork,four.cadenceWork);assert.equal(one.work.paletteUpdates,four.work.paletteUpdates);assert.equal(one.work.weightUpdates,four.work.weightUpdates);
  let fields=0,maxError=0;for(const [i,a]of [...one.rows,...one.cadenceRows].entries()){const b=[...four.rows,...four.cadenceRows][i];assert.equal(a.tick,b.tick);assert.deepEqual(semanticPose(a.snapshot.payload.controller.observation.actors),semanticPose(b.snapshot.payload.controller.observation.actors));
   const x=readFileSync(join(out,a.binary)),y=readFileSync(join(out,b.binary));assert.equal(x.length,y.length);assert.equal(x.length,32*1536*(64+60));
   const xf=new Float32Array(x.buffer,x.byteOffset,x.length/4),yf=new Float32Array(y.buffer,y.byteOffset,y.length/4);for(const[stride,start]of[[16,0],[15,32*1536*16]])for(let actor=0;actor<32;actor++)for(let corner=0;corner<1536;corner++)for(let field=0;field<stride!;field++){const k=start!+(actor*1536+corner)*stride!+field,q=start!+(actor*1536+variants[0].cornerMapping[corner])*stride!+field,error=Math.abs(xf[k]!-yf[q]!);assert(Number.isFinite(xf[k])&&Number.isFinite(yf[q])&&error<3e-5,'Actual one/four GPU field mismatch '+k);maxError=Math.max(maxError,error);fields++;}
   for(let actor=0;actor<32;actor++){const bounds=b.bounds.slice(actor*4,actor*4+4);assert.deepEqual(a.bounds[actor],[...Array.from({length:3},(_,j)=>Math.min(...bounds.map((q:any)=>q[j]))),...Array.from({length:3},(_,j)=>Math.max(...bounds.map((q:any)=>q[j+3])))]);}
  }
  assert.equal(fields,37*32*1536*31);return{actualGpuAndNativeFields:fields,maxError,oneWork:one.work,fourWork:four.work,cadenceDecisions:one.cadenceWork,materialWorkRatio:4,actorCornerWork:49152,scope:'Actual normal resident GPU owner; complete vertex readback is a private bounded numeric diagnostic, not normal frame processing. Whole parent qualification NOT_RUN.',formalP82_02:'NOT_RUN'};
 }}
],['scripts/engine/check-r15-controller-partition.ts','schemas/runtime-projection.schema.json','docs/design/R15-CONTROLLER-PARTITION-CONTRACT.json',...Object.keys(deps.metafile!.inputs),...nativeRuntimeEvidenceSources(),...rustInputs(),player,'target/debug/game-runtime.exe'],()=>files);
function runReject(path:string){const c=spawnSync(player,['--package',path,'--verify'],{encoding:'utf8',windowsHide:true,timeout:30000});save('reject-'+files.length+'.json',{exit:c.status,error:c.error?.message,stdout:c.stdout,stderr:c.stderr});assert(!c.error);assert.notEqual(c.status,0);assert.match(c.stderr,/NATIVE_CONTROLLER_PLAYER_(?:INVALID|RESOURCE_INVALID)/);}
