import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeAnimationProjection} from '../../studio/presentation/native-animation-projection.ts';
import {NativeWorldProjection} from '../../studio/presentation/native-world-projection.ts';
import {NativeControllerRenderProjection} from '../../studio/presentation/native-controller-render-projection.ts';
import {NativeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const out=mkdtempSync(resolve('artifacts/engine-product/N08/animation-clock-sharing-check-')),files=[];
const beforePath='artifacts/engine-product/N08/animation-clock-sharing-before-uc3kw_r1/result.json';
const before=JSON.parse(readFileSync(beforePath,'utf8')).sources;
const oldPaths={};
for(const name of ['native-animation-projection.ts','native-render-projection.ts']){
  const row=before.find(r=>r.source.endsWith(name));assert.equal(hashFile(row.snapshot),row.sha256);
  let code=readFileSync(row.snapshot,'utf8');
  code=code.replace(/(from\s+)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(oldPaths[p.slice(2)]??resolve(dirname(row.source),p)).href));
  const path=join(out,'before-'+name);writeFileSync(path,code);files.push(path);oldPaths[name]=path;
}
const OldAnimation=(await import(pathToFileURL(oldPaths['native-animation-projection.ts']).href)).NativeAnimationProjection;
const OldRender=(await import(pathToFileURL(oldPaths['native-render-projection.ts']).href)).NativeRenderProjection;
const oldFactories={...sessionProjectionFactories,controllerRender:(scene,world,resources,rendering,catalog,bindings,attachments)=>new NativeControllerRenderProjection(scene,world,resources,rendering,catalog,bindings,new OldRender(scene,world,resources,rendering),attachments)};
const clockKey={object:'actor:clock',component:'instance:clock'};
const clock={schemaVersion:'1.0.0',instanceId:'animation-instance:clock',animationId:'animation:clock',clipId:'clip:idle',simulationTicksPerSecond:60,anchorTick:0,positionTick:0,speedNumerator:1,speedDenominator:1,playing:true,loop:true};
function fixture(parts,clockCount=1){
  const keys=Array.from({length:clockCount},(_,i)=>({...clockKey,object:i?'actor:clock-'+i:clockKey.object}));
  const objects=[...keys.map(k=>k.object),...Array.from({length:parts},(_,i)=>'part:'+i)];
  const components=[...keys.map((k,i)=>[k,{component_type:'animation:clock',value:{...clock,instanceId:'animation-instance:clock-'+i}}]),...objects.slice(clockCount).map((object,i)=>[{object,component:'instance:binding'},{component_type:'render:animation',value:{clockObject:keys[i%clockCount].object,clockComponent:clockKey.component,sourcePath:'animations/clock.animation.json',sourceHash:'a'.repeat(64),skinId:'skin:'+object.slice(5)}}])];
  const world=new NativeWorldProjection({tick:0,objects,components});let reads=0,alter=()=>{};
  const observe=world.observe.bind(world);
  world.observe=requests=>{const result=observe(requests);for(const row of result.components)if(row.component?.component_type==='animation:clock'){reads++;alter(row);}return result;};
  return{world,parts:objects.slice(clockCount),reads:()=>reads,reset:()=>{reads=0;},alter:fn=>{alter=fn;}};
}
function normalize(value){const owned=structuredClone(value);function visit(v){if(!v||typeof v!=='object')return;for(const k of Object.keys(v)){if(k==='session'||k==='sessionId')v[k]='session:comparison';else visit(v[k]);}}visit(owned);return owned;}
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-s4blx7/prepared.json';
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const [p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h);
const root=join(out,'fixture');cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-s4blx7/fixture/mixed'),root,{recursive:true});
const executable=resolve('target/debug/game-runtime.exe');
const deps=await build({entryPoints:[import.meta.filename,'studio/workspace/runtime-session-worker.ts'],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','animation-clock-sharing','SCOPED_CLOCK_OBSERVATION_AND_ACTUAL_450TICK_PARITY_NOT_PERFORMANCE_QUALIFICATION',[
  {id:'one-four-eight-materials-one-private-observation-and-independent-return-values',run(){
    const rows=[];
    for(const count of [1,4,8]){
      const f=fixture(count),projection=new NativeAnimationProjection(f.world,true);assert.equal(f.reads(),1);
      const old=new OldAnimation(f.world,true);f.reset();
      const expected=f.parts.map(id=>old.binding(id,f.world));assert.equal(f.reads(),count);f.reset();
      const actual=projection.withSharedClocks(f.world,()=>f.parts.map(id=>projection.binding(id,f.world)));
      assert.equal(f.reads(),1);assert.deepEqual(actual,expected);
      if(count>1){actual[0].state.speed.numerator=99;assert.equal(actual[1].state.speed.numerator,1);}
      f.reset();projection.binding(f.parts[0],f.world);projection.binding(f.parts[0],f.world);assert.equal(f.reads(),2);
      projection.withSharedClocks(f.world,()=>{const one=projection.binding(f.parts[0],f.world);one.state.speed.numerator=99;assert.equal(projection.binding(f.parts[0],f.world).state.speed.numerator,1);});
      rows.push({materials:count,constructorReads:1,originalReads:count,sharedReads:1,unscopedReads:2,isolated:true});
    }
    const distinct=fixture(8,2),p=new NativeAnimationProjection(distinct.world,true);assert.equal(distinct.reads(),2);distinct.reset();
    const values=p.withSharedClocks(distinct.world,()=>distinct.parts.map(id=>p.binding(id,distinct.world)));
    assert.equal(distinct.reads(),2);assert.equal(new Set(values.map(v=>v.state.instanceId)).size,2);
    return{rows,distinctClocks:2,distinctClockReads:2};
  }},
  {id:'scope-world-tick-change-nesting-and-success-or-error-release',run(){
    const f=fixture(4),g=fixture(4),p=new NativeAnimationProjection(f.world,true);f.reset();g.reset();
    p.withSharedClocks(f.world,()=>{
      p.binding('part:0',f.world);p.binding('part:1',f.world);assert.equal(f.reads(),1);
      p.withSharedClocks(g.world,()=>{p.binding('part:0',g.world);p.binding('part:1',g.world);assert.equal(g.reads(),1);});
      p.binding('part:2',f.world);assert.equal(f.reads(),1);
      f.world.apply([{world:{tick:1,objects:[],components:[[clockKey,{...clock,positionTick:3}]],types:[[clockKey,'animation:clock']],enabled:[[clockKey,true]]}}],true);
      assert.equal(p.binding('part:0',f.world).state.positionTick,3);assert.equal(f.reads(),2);
    });
    f.alter(row=>{row.component.value.positionTick=7;});
    p.withSharedClocks(f.world,()=>assert.equal(p.binding('part:0',f.world).state.positionTick,7));
    f.alter(row=>{row.component.value.positionTick=8;});
    p.withSharedClocks(f.world,()=>assert.equal(p.binding('part:0',f.world).state.positionTick,8));
    assert.throws(()=>p.withSharedClocks(f.world,()=>{p.binding('part:0',f.world);throw Error('CONTROLLED_SCOPE_FAILURE');}),/CONTROLLED_SCOPE_FAILURE/);
    f.reset();p.binding('part:0',f.world);assert.equal(f.reads(),1);
    return{nestedWorldsIndependent:true,tickChangeReread:true,sameTickNextScopeFresh:true,exceptionReleases:true};
  }},
  {id:'malformed-clocks-are-never-cached-and-every-part-still-admits-source-and-skin',run(){
    const mutations=[row=>{row.component=null;},row=>{row.component.enabled=false;},row=>{row.component.component_type='wrong:type';},row=>{row.component.value.speedDenominator=0;},row=>{row.component.value.positionTick=NaN;},row=>{row.component.value.clipId='bad id';}];
    for(const mutate of mutations){const f=fixture(4),p=new NativeAnimationProjection(f.world,true),old=new OldAnimation(f.world,true);f.alter(mutate);let oldCode;try{old.binding('part:0',f.world);}catch(e){oldCode=e.code??e.message;}assert(oldCode);
      f.reset();p.withSharedClocks(f.world,()=>{for(let i=0;i<2;i++)assert.throws(()=>p.binding('part:0',f.world),e=>(e.code??e.message)===oldCode);});assert.equal(f.reads(),2);
      f.alter(()=>{});assert(p.withSharedClocks(f.world,()=>p.binding('part:0',f.world)));
    }
    const f=fixture(2),observe=f.world.observe.bind(f.world);let invalid=false;
    f.world.observe=requests=>{const result=observe(requests);if(invalid)for(const row of result.components)if(row.key.object==='part:1'&&row.component?.component_type==='render:animation')row.component.value.skinId='bad id';return result;};
    invalid=true;assert.throws(()=>new NativeAnimationProjection(f.world,true),/ANIMATION_SCENE_BINDING_INVALID/);
    return{invalidClockVariants:mutations.length,repeatedFailuresReadAgain:true,recoveryFresh:true,secondPartInvalidSkinRejected:true};
  }},
  {id:'actual32actors450ticks-complete-prechange-render-audio-ui-and-clock-read-counts',async run(){
    // Preserve the original method for explicit observe.call(this, requests).
    // eslint-disable-next-line typescript/unbound-method
    const observe=NativeWorldProjection.prototype.observe;let label='current';const counts={current:new Map(),before:new Map()};
    NativeWorldProjection.prototype.observe=function(requests){const result=observe.call(this,requests),n=result.components.filter(r=>r.component?.component_type==='animation:clock').length;if(n)counts[label].set(result.tick,(counts[label].get(result.tick)??0)+n);return result;};
    const options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1'};let current,original;
    try{
      current=await NativeProjectSession.open(root,executable,options,sessionProjectionFactories);label='before';original=await NativeProjectSession.open(root,executable,options,oldFactories);
      const rows=[];
      for(let tick=0;tick<=450;tick++){
        if(tick){label='current';const a=await current.advanceForHost([[]]);label='before';const b=await original.advanceForHost([[]]);assert.equal(a.summary.failure,null);assert.deepEqual(normalize(a.summary),normalize(b.summary));}
        assert.deepEqual(normalize(current.renderSnapshot(1,tick)),normalize(original.renderSnapshot(1,tick)));
        assert.deepEqual(normalize(current.audioSnapshot()),normalize(original.audioSnapshot()));
        assert.deepEqual(normalize(current.uiCatalog),normalize(original.uiCatalog));
        for(const doc of current.uiCatalog?.documents??[])assert.deepEqual(normalize(current.uiStateSnapshot(doc.id)),normalize(original.uiStateSnapshot(doc.id)));
        const a=counts.current.get(tick)??0,b=counts.before.get(tick)??0;
        if(tick){assert.equal(a,32);assert.equal(b,128);}rows.push({tick,current:a,before:b});
      }
      const work=join(out,'work.json');writeFileSync(work,JSON.stringify(rows,null,2));files.push(work);
      return{actors:32,ticks:450,completeFrames:451,completeAudioUi:true,perTickReads:{before:128,current:32},savedClockObservations:450*96,controls:[121,241,301,331,361,421],work};
    }finally{NativeWorldProjection.prototype.observe=observe;await current?.close();await original?.close();if(current)assert(Object.values(current.transportResidency).every(v=>v===0));if(original)assert(Object.values(original.transportResidency).every(v=>v===0));}
  }},
], [...Object.keys(deps.metafile.inputs),beforePath,...before.map(r=>r.snapshot),preparedPath,...Object.keys(prepared.projectHashes),executable,'docs/development/contracts/N08-ANIMATION-CLOCK-SHARING.json'],()=>files);
