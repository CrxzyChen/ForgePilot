import assert from 'node:assert/strict';
import {cpSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {NativeControllerRenderProjection} from '../../studio/presentation/native-controller-render-projection.ts';
import {NativeRenderEncoder} from '../../studio/presentation/native-render-bridge.ts';
import {NativeWorkerRenderFieldEncoder} from '../../studio/presentation/native-worker-render-fields.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';

const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-animation-binding-check-'));
const beforePath='artifacts/engine-product/N08/native-animation-binding-before-1sgkhbfe/result.json';
const before=JSON.parse(readFileSync(beforePath,'utf8')).sources.find(r=>r.source.endsWith('native-render-projection.ts'));
assert.equal(hashFile(before.snapshot),before.sha256);
let baseline=readFileSync(before.snapshot,'utf8');
baseline=baseline.replace(/(from\s+)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(before.source),p)).href));
const baselinePath=join(out,'before.ts');writeFileSync(baselinePath,baseline);
const Old=(await import(pathToFileURL(baselinePath).href)).NativeRenderProjection;
const oldFactories={...sessionProjectionFactories,controllerRender:(scene,world,resources,rendering,catalog,bindings,attachments)=>new NativeControllerRenderProjection(scene,world,resources,rendering,catalog,bindings,new Old(scene,world,resources,rendering),attachments)};
const preparedPath='artifacts/engine-product/N08/studio-engine-profile-prepared-h46NTt/prepared.json';
const prepared=JSON.parse(readFileSync(preparedPath,'utf8'));
for(const [p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h);
const root=join(out,'fixture');cpSync(resolve('artifacts/engine-product/N08/studio-engine-profile-prepared-h46NTt/fixture/mixed'),root,{recursive:true});
const executable=resolve('target/debug/game-runtime.exe'),options={render:true,seed:1801,componentObservation:'presentation-audio2-components/1'};
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
function normalize(value){const owned=structuredClone(value);function visit(v){if(!v||typeof v!=='object')return;for(const k of Object.keys(v)){if(k==='session'||k==='sessionId')v[k]='session:comparison';else visit(v[k]);}}visit(owned);return owned;}
const artifacts=[baselinePath];
await runEngineGate('N08','engine-product-development/1','native-animation-binding-reuse','ACTUAL_NATIVE_450TICK_PRECHANGE_PROJECTION_PARITY_NOT_PERFORMANCE_QUALIFICATION',[
  {id:'32actors450ticks-moving-bindings-control-transitions-and-complete-render-audio-ui',async run(){
    const current=await NativeProjectSession.open(root,executable,options,sessionProjectionFactories);let original;
    const rows=[],transitions=new Set(),encoder=new NativeRenderEncoder(),fields=new NativeWorkerRenderFieldEncoder();
    let retained=0,changed=0,omittedBindings=0,initial,initialCopy;
    try{
      original=await NativeProjectSession.open(root,executable,options,oldFactories);
      let prior,priorOld;
      for(let tick=0;tick<=450;tick++){
        if(tick){const a=await current.advanceForHost([[]]),b=await original.advanceForHost([[]]);assert.equal(a.summary.failure,null);assert.deepEqual(normalize(a.summary),normalize(b.summary));}
        const frame=current.renderSnapshot(1,tick),expected=original.renderSnapshot(1,tick);
        assert.equal(frame.payload.controller.observation.actors.length,32);assert.deepEqual(normalize(frame),normalize(expected));
        assert.deepEqual(normalize(current.audioSnapshot()),normalize(original.audioSnapshot()));
        assert.deepEqual(normalize(current.uiCatalog),normalize(original.uiCatalog));
        for(const document of current.uiCatalog?.documents??[])assert.deepEqual(normalize(current.uiStateSnapshot(document.id)),normalize(original.uiStateSnapshot(document.id)));
        if(!tick){initial=frame;initialCopy=normalize(frame);}
        const old=new Map(prior?.drawables.map(d=>[d.id,d])??[]),oldBaseline=new Map(priorOld?.drawables.map(d=>[d.id,d])??[]);
        let reusedAtTick=0,changedAtTick=0;
        for(const d of frame.payload.drawables){const p=old.get(d.id);if(!d.animation||!p?.animation)continue;
          const same=JSON.stringify(d.animation)===JSON.stringify(p.animation);
          if(d!==p&&same){assert.equal(d.animation,p.animation);assert(Object.isFrozen(d.animation)&&Object.isFrozen(d.animation.state)&&Object.isFrozen(d.animation.state.speed));reusedAtTick++;}
          if(!same){assert.notEqual(d.animation,p.animation);changedAtTick++;transitions.add(tick);}
          const baselineEntry=expected.payload.drawables.find(v=>v.id===d.id),oldEntry=oldBaseline.get(d.id);
          if(d!==p&&same&&baselineEntry!==oldEntry)assert.notEqual(baselineEntry.animation,oldEntry.animation);
        }
        const {controller:_controller,...payload}=frame.payload;
        const delivery=fields.encode(encoder.encode(payload),current.observe([]));
        if(delivery)for(const update of delivery.updates.drawables)if(update.keys.includes('animation')&&!Object.hasOwn(update.values,'animation'))omittedBindings++;
        retained+=reusedAtTick;changed+=changedAtTick;rows.push({tick,reusedAtTick,changedAtTick});
        prior=frame.payload;priorOld=expected.payload;
      }
      assert.deepEqual(normalize(initial),initialCopy);
      for(const tick of [241,301,331,361,421])assert(transitions.has(tick),'Missing control transition '+tick);
      assert(rows.slice(122,240).every(r=>r.reusedAtTick===128));assert(retained>10000&&changed>0&&omittedBindings>10000);
      const path=join(out,'work.json');writeFileSync(path,JSON.stringify(rows,null,2));artifacts.push(path);
      return{ticks:450,actors:32,completeFramesEqual:451,completeAudioAndUiEveryTick:true,immutableMovingBindingReuses:retained,changedBindings:changed,transitionTicks:[...transitions],omittedWorkerBindingFields:omittedBindings,initialFrameUnchanged:true,work:path};
    }finally{await current.close();await original?.close();assert(Object.values(current.transportResidency).every(v=>v===0));if(original)assert(Object.values(original.transportResidency).every(v=>v===0));}
  }},
], [...Object.keys(deps.metafile.inputs),beforePath,before.snapshot,preparedPath,...Object.keys(prepared.projectHashes),executable,'docs/development/contracts/N08-NATIVE-ANIMATION-BINDING-REUSE.json'],()=>artifacts);
