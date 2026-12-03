import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {NativeProjectSession} from '../../studio/runtime-host/native-project-session.ts';
import {NativeAnimationProjection} from '../../studio/presentation/native-animation-projection.ts';
import {NativeControllerRenderProjection} from '../../studio/presentation/native-controller-render-projection.ts';
import {sessionProjectionFactories} from '../../studio/presentation/session-projection-factories.ts';
import {hashFile,runEngineGate} from '../engine/evidence.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const beforePath=resolve('artifacts/engine-product/N08/binding-admission-before-4x9zlmlw/result.json'),before=read(beforePath);
const saved=before.sources.find(r=>r.source.endsWith('native-animation-projection.ts'));assert(saved);assert.equal(hashFile(saved.snapshot),saved.sha256);
const preparedPath=resolve('artifacts/engine-product/N08/input-composed-marker-prepared-GAvyuy/prepared.json'),prepared=read(preparedPath),executable=resolve('target/release/game-runtime.exe');
for(const[p,h]of Object.entries(prepared.projectHashes))assert.equal(hashFile(p),h,p);
const receipt=resolve('artifacts/engine-product/N08/studio-commit-clock-build-qJSmSC/result.json');assert.equal(hashFile(executable),read(receipt).binaries[executable]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/binding-admission-paired-')),files=[];
const rewrite=(code,source,overrides={})=>code.replace(/(from\s+)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(overrides[p]??resolve(dirname(source),p)).href));
const oldAnimationPath=join(out,'before-animation.ts');writeFileSync(oldAnimationPath,rewrite(readFileSync(saved.snapshot,'utf8'),saved.source));files.push(oldAnimationPath);
const renderSource=resolve('studio/presentation/native-render-projection.ts'),oldRenderPath=join(out,'before-render.ts');writeFileSync(oldRenderPath,rewrite(readFileSync(renderSource,'utf8'),renderSource,{'./native-animation-projection.ts':oldAnimationPath}));files.push(oldRenderPath);
const OldAnimation=(await import(pathToFileURL(oldAnimationPath).href)).NativeAnimationProjection,OldRender=(await import(pathToFileURL(oldRenderPath).href)).NativeRenderProjection;
const oldFactories={...sessionProjectionFactories,controllerRender:(scene,world,resources,rendering,catalog,bindings,attachments)=>new NativeControllerRenderProjection(scene,world,resources,rendering,catalog,bindings,new OldRender(scene,world,resources,rendering),attachments)};
const deps=await build({entryPoints:[import.meta.filename,oldRenderPath],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
function normalized(value){const result=structuredClone(value);function visit(v){if(!v||typeof v!=='object')return;for(const k of Object.keys(v))if(k==='session'||k==='sessionId')v[k]='session:comparison';else visit(v[k]);}visit(result);return result;}
await runEngineGate('N08','engine-product-development/1','binding-admission-paired','IMMEDIATE_FROZEN_BASELINE_450TICK_EQUALITY_AND_ADMISSION_COUNTS_NOT_QUALIFICATION',[
 {id:'32actors-four-material-parts-all-clock-transitions-and-complete-presentation',async run(){
  // Preserve original methods for instrumented calls and restore in finally.
  // eslint-disable-next-line typescript/unbound-method
  const currentBinding=NativeAnimationProjection.prototype.binding,oldBinding=OldAnimation.prototype.binding;
  let currentAdmissions=0,oldAdmissions=0;
  NativeAnimationProjection.prototype.binding=function(...args){const before=this.work.admittedBindings;const result=currentBinding.apply(this,args);currentAdmissions+=this.work.admittedBindings-before;return result;};
  OldAnimation.prototype.binding=function(...args){const result=oldBinding.apply(this,args);if(result)oldAdmissions++;return result;};
  const sessions=[],rows=[];
  try{
   for(const ports of [oldFactories,sessionProjectionFactories])sessions.push(await NativeProjectSession.open(prepared.project,executable,{render:true,seed:1801,componentObservation:'presentation-audio2-components/1'},ports));
   for(let tick=1;tick<=450;tick++){
    const before=[oldAdmissions,currentAdmissions],results=[],elapsed=[];
    for(const side of tick%2?[0,1]:[1,0]){const start=performance.now();results[side]=await sessions[side].advanceForHost([[]]);elapsed[side]=performance.now()-start;assert.equal(sessions[side].tick,tick);}
    assert.deepEqual(normalized(results[0].summary),normalized(results[1].summary));
    assert.deepEqual(normalized(sessions[0].renderSnapshot(1,tick)),normalized(sessions[1].renderSnapshot(1,tick)));
    assert.deepEqual(normalized(sessions[0].audioSnapshot()),normalized(sessions[1].audioSnapshot()));
    for(const doc of sessions[0].uiCatalog.documents)assert.deepEqual(normalized(sessions[0].uiStateSnapshot(doc.id)),normalized(sessions[1].uiStateSnapshot(doc.id)));
    const admissions=[oldAdmissions-before[0],currentAdmissions-before[1]];assert.equal(admissions[0],128);assert(admissions[1]>=0&&admissions[1]<=128);rows.push({tick,admissions,elapsedMs:elapsed});
   }
  }finally{NativeAnimationProjection.prototype.binding=currentBinding;OldAnimation.prototype.binding=oldBinding;for(const s of sessions)await s.close();}
  assert.equal(rows.length,450);assert(sessions.every(s=>Object.values(s.transportResidency).every(v=>v===0)));
  const path=join(out,'samples.json');writeFileSync(path,JSON.stringify({qualification:'NOT_RUN',scope:'Alternating paired headless sessions; includes diagnostics, not ordinary-window performance.',rows},null,2));files.push(path);
  const counts=rows.reduce((n,r)=>[n[0]+r.admissions[0],n[1]+r.admissions[1]],[0,0]);assert(counts[1]<counts[0]/4);
  return{path,ticks:450,actors:32,partsPerActor:4,completeRenderAudioUiAndSummaryEqual:true,admissions:{before:counts[0],current:counts[1],saved:counts[0]-counts[1]},changedTicks:rows.filter(r=>r.admissions[1]>0).map(r=>({tick:r.tick,admissions:r.admissions[1]})),controls:[121,241,301,331,361,421]};
 }}],[...Object.keys(deps.metafile.inputs),beforePath,saved.snapshot,preparedPath,receipt,executable,...Object.keys(prepared.projectHashes),'docs/development/contracts/N08-BINDING-ADMISSION-REUSE.json'],()=>files);
