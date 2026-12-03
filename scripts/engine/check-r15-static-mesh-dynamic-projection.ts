import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {NativeRenderProjection} from '../../studio/presentation/native-render-projection.ts';
import {NativeWorldProjection} from '../../studio/presentation/native-world-projection.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {createControllerInputProjectFixture} from './controller-input-project-fixture.ts';
import {runEngineGate,hashFile} from './evidence.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
const baseline='artifacts/engine-functional/R15/static-mesh-dynamic-before/run-RbnclO/result.json',frozen=JSON.parse(readFileSync(baseline,'utf8')),oraclePath=frozen.cases[0].details.oracle;assert.equal(hashFile(oraclePath),frozen.cases[0].details.oracleSha256);const oracle=await import(pathToFileURL(oraclePath).href);
mkdirSync('artifacts/engine-functional/r15-static-mesh-dynamic-projection',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-static-mesh-dynamic-projection/run-')),files:string[]=[oraclePath];
let lastWorld:any,f:ReturnType<typeof createControllerInputProjectFixture>;
await runEngineGate('R15','r15-render-animation/1','static-mesh-dynamic-projection','CONSTRUCTION_ORIGINAL_ORACLE_NATIVE720TICK_FIELDS_AND_NEGATIVES_NOT_DEFAULT_QUALIFICATION',[
 {id:'actual720native-ticks-full672drawable-original-projection-oracle-equality-and-static-component-access-reduction',async run(){
  f=createControllerInputProjectFixture(out);const original=NativeRenderProjection.prototype.update,observe=NativeWorldProjection.prototype.observe;let shadow:any,worldOwner:any,mode='other',calls=0,compared=0;const work={optimizedComponentReads:0,originalComponentReads:0};
  NativeWorldProjection.prototype.observe=function(keys:any){if(mode==='optimized')work.optimizedComponentReads+=keys.length;if(mode==='original')work.originalComponentReads+=keys.length;return observe.call(this,keys);};
  NativeRenderProjection.prototype.update=function(world,changes){
   if(world!==worldOwner){mode='other';worldOwner=world;shadow=new oracle.NativeRenderProjection(f.scene,world,f.definition.resources,f.definition.rendering);}
   try{mode='optimized';original.call(this,world,changes);mode='original';shadow.update(world,changes);mode='other';
    const actual=this.snapshot('session:oracle',1,calls,world.tick),expected=shadow.snapshot('session:oracle',1,calls,world.tick);assert.deepEqual(actual,expected);assert.deepEqual(this.error,shadow.error);calls++;if(actual){assert.equal(actual.payload.drawables.length,672);compared+=actual.payload.drawables.length;}lastWorld=world;
   }finally{mode='other';}
  };
  let host;
  try{host=await NativeProjectSession.open(f.root,resolve('target/release/game-runtime.exe'),{render:true});for(let tick=0;tick<720;tick++){const value=tick%2;assert.equal((await host.advance([[{action:'render:marker',phase:'value',value}]])).failure,null);}assert(calls>=721);assert(work.optimizedComponentReads<work.originalComponentReads);}
  finally{NativeRenderProjection.prototype.update=original;NativeWorldProjection.prototype.observe=observe;await host?.close();}
  const raw=join(out,'comparison.json');writeFileSync(raw,JSON.stringify({calls,compared,work,allActualTicks:720,originalOracle:oraclePath,scope:'Every committed default neutral Tick full display payload compared to original complete converter; component access counts are work evidence, not CPU attribution or end-to-end qualification.'},null,2));files.push(raw,...readdirSync(f.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));return{raw,calls,compared,work,sourceTicks:720,originalFieldEquality:true,qualification:'NOT_RUN'};
 }},
 {id:'static-source-invalidation-clock-errors-singular-transform-visibility-order-disable-reenable-and-error-recovery-original-oracle',run(){
  assert(lastWorld&&f);const objectId=lastWorld.objectIds().find((id:string)=>lastWorld.componentTypes(id).some((c:any)=>c.type==='render:animation'))!;
  const entries=lastWorld.observe(lastWorld.componentTypes(objectId).map((c:any)=>c.key)).components;
  const object={id:objectId,components:entries.map((r:any)=>({id:r.key.component,type:r.component.component_type,data:r.component.value}))},animation=object.components.find((c:any)=>c.type==='render:animation')!,clock={object:animation.data.clockObject as string,component:animation.data.clockComponent as string},material=object.components.find((c:any)=>c.type==='render:material')!,mesh=object.components.find((c:any)=>c.type==='render:mesh3d')!;
  let active:any,comparisons=0;
  const world=new Proxy(lastWorld,{get(target,key){if(key==='observe')return(keys:any)=>{const result=target.observe(keys);if(active?.component)for(const r of result.components)if(r.key.object===active.component.object&&r.key.component===active.component.component)active.mutate(r.component.value);return result;};if(key==='objectPresentation')return(id:string)=>{const result=target.objectPresentation(id);if(active?.presentation&&id===object.id){const copy=structuredClone(result);active.presentation(copy);return copy;}return result;};if(key==='componentTypes')return(id:string)=>{const result=target.componentTypes(id);if(active?.extra&&id===object.id)return[...result,active.extra];return result;};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});
  const fresh=()=>({actual:new NativeRenderProjection(f.scene,world,f.definition.resources,f.definition.rendering),expected:new oracle.NativeRenderProjection(f.scene,world,f.definition.resources,f.definition.rendering)});
  const compare=(p:ReturnType<typeof fresh>,changes:any)=>{p.actual.update(world,changes);p.expected.update(world,changes);assert.deepEqual(p.actual.error,p.expected.error);assert.deepEqual(p.actual.snapshot('session:oracle',1,1,world.tick),p.expected.snapshot('session:oracle',1,1,world.tick));comparisons++;};
  const clockChange={objects:[],components:[{key:clock,type:'animation:clock'}]};
  for(const bad of [
   {component:{object:object.id,component:material.id},mutate:(v:any)=>v.roughness=NaN,type:'render:material'},
   {component:{object:object.id,component:material.id},mutate:(v:any)=>v.extra=true,type:'render:material'},
   {component:{object:object.id,component:mesh.id},mutate:(v:any)=>v.mesh='mesh:missing',type:'render:mesh3d'},
   {component:clock,mutate:(v:any)=>v.speedDenominator=0,type:'animation:clock'},
   {presentation:(p:any)=>p.matrix3d.fill(0)},
   {extra:{key:{object:object.id,component:'instance:unsupported'},type:'render:unsupported'}},
  ]){active=undefined;const p=fresh();active=bad;const components=bad.component?[{key:bad.component,type:bad.type}]:bad.extra?[bad.extra]:clockChange.components;compare(p,{objects:[],components,objectStates:bad.presentation?[object.id]:[]});assert(p.actual.error);assert.equal(p.actual.snapshot('session:oracle',1,1,world.tick),undefined);active=undefined;compare(p,{objects:[object.id],components:[]});assert.equal(p.actual.error,undefined);}
  active=undefined;const p=fresh();active={presentation:(s:any)=>{s.metadata.effective.visible=false;s.metadata.local.order=77;}};compare(p,{...clockChange,objectStates:[object.id]});assert.equal(p.actual.error,undefined);active={presentation:(s:any)=>s.metadata.effective.enabled=false};compare(p,{...clockChange,objectStates:[object.id]});assert.equal(p.actual.error,undefined);active=undefined;compare(p,{...clockChange,objectStates:[object.id]});assert.equal(p.actual.error,undefined);
  return{comparisons,lateStaticSourceErrorsRejected:true,clockValidationRetained:true,singularWorldRejected:true,unknownRenderRejected:true,errorSnapshotUnavailable:true,recoveryUsesFullConversion:true,visibilityOrderDisableReenable:true,oracleHash:hashFile(oraclePath)};
 }}
],['scripts/engine/check-r15-static-mesh-dynamic-projection.ts','docs/design/R15-STATIC-MESH-DYNAMIC-PROJECTION-CONTRACT.json',baseline,oraclePath,'studio/presentation/native-render-projection.ts','studio/presentation/native-render3d.ts','scripts/engine/controller-input-project-fixture.ts','target/release/game-runtime.exe',...nativeRuntimeEvidenceSources()],()=>files);
