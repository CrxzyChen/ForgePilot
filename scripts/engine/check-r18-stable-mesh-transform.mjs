import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeRenderProjection} from '../../studio/presentation/native-render-projection.ts';
import {NativeWorldProjection} from '../../studio/presentation/native-world-projection.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const source=resolve('studio/presentation/native-render-projection.ts');
const base=resolve('artifacts/engine-functional/r18-stable-mesh-transform');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),baseline=process.argv.includes('--baseline');
let frozenPath, frozen;
if(baseline){
 // Freeze the current converter before changing transform reuse.
 const snapshot=join(out,'original.ts'),oracle=join(out,'original.mjs');copyFileSync(source,snapshot);
 const built=await build({stdin:{contents:readFileSync(source,'utf8'),loader:'ts',resolveDir:dirname(source)},bundle:true,platform:'node',format:'esm',packages:'external',outfile:oracle,metafile:true,logLevel:'silent'});
 frozen={identity:'r18-stable-mesh-transform/1',source:{path:source,sha256:hashFile(source),snapshot},oracle:{path:oracle,sha256:hashFile(oracle)},dependencies:Object.fromEntries(Object.keys(built.metafile.inputs).filter(p=>p!=='<stdin>').map(p=>[resolve(p),hashFile(p)])),
  scope:readJson('docs/testing/R18-STABLE-MESH-TRANSFORM-v1.json').scope,
  baseline:'Current same-transform animation updates regenerate worldMatrix and transform3d. Freeze full original converter, require unchanged-field reference reuse plus exact payload and failure parity.',
  acceptance:['144 real nativeTicks, full payload/error equality every projection update','same-transform hot mesh worldMatrix and transform3d retain admitted references; static read work unchanged','dynamic transform and visibility/order/disable/re-enable parity','dual2D/3D object keeps both drawable spaces','static material/mesh and unknown-component failures invalidate output and recover through full conversion','no performance qualification from work counts'],qualification:'NOT_RUN'};
 frozenPath=join(out,'frozen.json');writeFileSync(frozenPath,JSON.stringify(frozen,null,2)+'\n');
}else{frozenPath=resolve(process.argv[2]);frozen=readJson(frozenPath);}
assert.equal(hashFile(frozen.oracle.path),frozen.oracle.sha256);assert.equal(hashFile(frozen.source.snapshot),frozen.source.sha256);
for(const[p,h]of Object.entries(frozen.dependencies))assert.equal(hashFile(p),h,p);
const oracle=await import(pathToFileURL(frozen.oracle.path).href);
const profile=readJson('docs/testing/R18-WORKBENCH-LONG-RUN-v1.json');assert.equal(hashFile(profile.sourceJourney.path),profile.sourceJourney.sha256);
const seed=readJson(profile.sourceJourney.path).find(r=>r.id==='mixed'),root=join(out,'project'),files=[];
assert.equal(seed.status,'PASS');
for(const[p,h]of Object.entries(seed.completedSource)){const from=join(seed.root,p),to=join(root,p);assert.equal(hashFile(from),h);mkdirSync(dirname(to),{recursive:true});copyFileSync(from,to);files.push(from,to);}
const releasePath='artifacts/engine-functional/r18-current-release/prepared-QgucB9/build-binding.json',release=readJson(releasePath);
assert.equal(hashFile(releasePath),readJson('docs/testing/R18-STABLE-MESH-TRANSFORM-v1.json').runtimeBindingSha256);
for(const e of release.executables)assert.equal(hashFile(e.path),e.sha256);
const runtime=release.executables.find(e=>e.name==='game-runtime').path;
const backend={imageInspectorExecutable:release.executables.find(e=>e.name==='ai-game-player').path,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')};
const definition=prepareNativeProjectDefinition(root,undefined,backend);
assert.equal(definition.scene.space,'mixed');
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
let lastWorld;const artifacts=[frozenPath,frozen.source.snapshot,frozen.oracle.path];
await runEngineGate('R18','r18-engine-qualification/1',baseline?'stable-mesh-transform-baseline':'stable-mesh-transform',
 baseline?'FROZEN_CURRENT_WORK_BASELINE_NOT_QUALIFICATION':'MIXED_MESH_ORIGINAL_ORACLE_AND_INVALIDATION_NOT_QUALIFICATION',[
 {id:'current-mixed144ticks-full-payload-oracle-and-static-read-work',async run(){
  // Retain the original methods; both are invoked with an explicit receiver below.
  // eslint-disable-next-line typescript/unbound-method
  const update=NativeRenderProjection.prototype.update,observe=NativeWorldProjection.prototype.observe;
  let shadow,owner,mode='cold',calls=0,hotCalls=0;const work={candidateReads:0,originalReads:0,stableMatrices:0,reusedMatrices:0,reusedTransforms:0,staticInvalidations:[]};
  NativeWorldProjection.prototype.observe=function(keys){if(mode==='candidate')work.candidateReads+=keys.length;if(mode==='original')work.originalReads+=keys.length;return observe.call(this,keys);};
  NativeRenderProjection.prototype.update=function(world,changes){
   const cold=world!==owner;
   if(cold){mode='cold';owner=world;shadow=new oracle.NativeRenderProjection(definition.scene,world,definition.resources,definition.rendering);}
   const before=this.snapshot('session:oracle',1,calls,world.tick);
   try{
    mode=cold?'cold':'candidate';update.call(this,world,changes);
    mode=cold?'cold':'original';shadow.update(world,changes);mode='cold';
    assert.deepEqual(this.error,shadow.error);
    assert.deepEqual(this.snapshot('session:oracle',1,calls,world.tick),shadow.snapshot('session:oracle',1,calls,world.tick));
    const after=this.snapshot('session:oracle',1,calls,world.tick);
    if(!cold&&before&&after){const old=new Map(before.payload.drawables.map(d=>[d.id,d]));for(const d of after.payload.drawables){const prior=old.get(d.id);if(d!==prior&&d.space==='3d'&&d.primitive==='mesh3d'&&d.worldMatrix&&prior?.worldMatrix&&d.worldMatrix.every((n,i)=>Object.is(n,prior.worldMatrix[i]))){
      const staticChanges=changes.components.filter(c=>c.key.object===d.objectId&&c.type!=='core:transform3d');
      if(changes.objects.includes(d.objectId)||staticChanges.length){work.staticInvalidations.push({tick:world.tick,object:d.objectId,changes:staticChanges,objectMembership:changes.objects.includes(d.objectId)});continue;}
      work.stableMatrices++;if(d.worldMatrix===prior.worldMatrix)work.reusedMatrices++;if(d.transform3d===prior.transform3d)work.reusedTransforms++;}}}
    assert.equal(this.error,undefined);calls++;if(!cold)hotCalls++;lastWorld=world;
   }finally{mode='cold';}
  };
  let host;
  try{host=await NativeProjectSession.open(root,runtime,{render:true,seed:1801,compilerBackend:backend});for(let tick=0;tick<144;tick++){const r=await host.advance([[]]);assert.equal(r.failure,null);assert.equal(r.next_tick,tick+1);}assert(hotCalls>=144);}
  finally{NativeRenderProjection.prototype.update=update;NativeWorldProjection.prototype.observe=observe;await host?.close();}
  assert.equal(work.candidateReads,work.originalReads);assert(work.stableMatrices>0);
  const record={calls,hotCalls,work,originalOracle:frozen.oracle,sourceTicks:144,sourceScaleUnchanged:true,qualification:'NOT_RUN'};
  const path=join(out,'work.json');writeFileSync(path,JSON.stringify(record,null,2)+'\n');artifacts.push(path);assert.equal(work.reusedMatrices,work.stableMatrices,'STABLE_WORLD_MATRIX_REBUILT');assert.equal(work.reusedTransforms,work.stableMatrices,'STABLE_TRANSFORM_REBUILT');return record;
 }},
 {id:'mixed-static-invalidation-dual-space-and-transform-oracle',run(){
  assert(lastWorld);
  const object=lastWorld.objectIds().find(id=>{const types=lastWorld.componentTypes(id).map(c=>c.type);return types.includes('render:mesh3d')&&types.includes('render:material')&&!types.includes('render:shape2d');});assert(object);
  const types=lastWorld.componentTypes(object),material=types.find(c=>c.type==='render:material'),mesh=types.find(c=>c.type==='render:mesh3d');
  const shapeObject=lastWorld.objectIds().find(id=>lastWorld.componentTypes(id).some(c=>c.type==='render:shape2d'));assert(shapeObject);
  const shapeKey=lastWorld.componentTypes(shapeObject).find(c=>c.type==='render:shape2d').key;
  const shape=lastWorld.observe([shapeKey]).components[0].component;
  const extra={key:{object,component:'instance:r18-dual-shape'},type:'render:shape2d'};
  let active,comparisons=0;
  const world=new Proxy(lastWorld,{get(target,key){
   if(key==='componentTypes')return id=>{const values=target.componentTypes(id);return id===object&&active?.extra?[...values,active.extra]:values;};
   if(key==='objectPresentation')return id=>{const value=target.objectPresentation(id);if(id===object&&active?.presentation){const copied=structuredClone(value);active.presentation(copied);return copied;}return value;};
   if(key==='observe')return keys=>{const original=keys.filter(k=>k.component!==extra.key.component),result=target.observe(original);if(active?.extra?.type==='render:shape2d'&&keys.some(k=>k.component===extra.key.component))result.components.push({key:extra.key,component:structuredClone(shape)});if(active?.component)for(const c of result.components)if(c.key.object===object&&c.key.component===active.component.component)active.mutate(c.component.value);return result;};
   const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;
  }});
  const fresh=()=>({actual:new NativeRenderProjection(definition.scene,world,definition.resources,definition.rendering),expected:new oracle.NativeRenderProjection(definition.scene,world,definition.resources,definition.rendering)});
  const compare=(pair,changes)=>{pair.actual.update(world,changes);pair.expected.update(world,changes);assert.deepEqual(pair.actual.error,pair.expected.error);const value=pair.actual.snapshot('session:oracle',1,1,world.tick);assert.deepEqual(value,pair.expected.snapshot('session:oracle',1,1,world.tick));comparisons++;return value;};
  const changed={objects:[],components:[],objectStates:[object]};
  const pair=fresh();
  for(const edit of [p=>{p.matrix3d[9]+=3;},p=>{p.matrix3d[0]+=1e-12;},p=>{p.matrix3d[1]=-0;},p=>{p.metadata.effective.visible=false;p.metadata.local.order=77;},p=>{p.metadata.effective.enabled=false;},()=>{}]){active={presentation:edit};compare(pair,changed);assert.equal(pair.actual.error,undefined);}
  active={extra};const dual=compare(pair,{objects:[],components:[extra]});assert(dual.payload.drawables.some(d=>d.objectId===object&&d.space==='2d'));assert(dual.payload.drawables.some(d=>d.objectId===object&&d.space==='3d'));
  active={extra,presentation:p=>{p.matrix3d[9]+=7;p.matrix[4]+=2;}};compare(pair,changed);assert.equal(pair.actual.error,undefined);
  active=undefined;compare(pair,{objects:[],components:[{key:extra.key,type:null}]});
  for(const bad of [
   {component:material.key,type:material.type,mutate:v=>{v.roughness=NaN;}},
   {component:material.key,type:material.type,mutate:v=>{v.extra=true;}},
   {component:mesh.key,type:mesh.type,mutate:v=>{v.mesh='mesh:missing';}},
   {presentation:p=>{p.matrix3d.fill(0);}},
   {presentation:p=>{p.matrix3d[0]=NaN;}},
   {presentation:p=>{p.matrix3d[9]=Infinity;}},
   {extra:{key:{object,component:'instance:unsupported'},type:'render:unsupported'}},
  ]){
   active=undefined;const p=fresh();active=bad;
   compare(p,{objects:[],components:bad.component?[{key:bad.component,type:bad.type}]:bad.extra?[bad.extra]:[],objectStates:bad.presentation?[object]:[]});assert(p.actual.error);assert.equal(p.actual.snapshot('session:oracle',1,1,world.tick),undefined);
   active=undefined;compare(p,{objects:[object],components:[]});assert.equal(p.actual.error,undefined);
  }
  return{comparisons,dualSpace:true,sourceInvalidation:true,errorsAndRecovery:true,metadataAndTransform:true};
 }}
], [process.argv[1],source,frozenPath,frozen.source.snapshot,frozen.oracle.path,profile.sourceJourney.path,releasePath,...release.executables.map(e=>e.path),backend.uiFontPath,...Object.keys(deps.metafile.inputs),...files],()=>artifacts);
console.log(JSON.stringify({out,frozen:frozenPath,baseline}));
