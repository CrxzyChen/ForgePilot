/** Reuse the full differential, add key-field controls and untimed work counters. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-combined-selection.mjs');
let code=readFileSync(source,'utf8').replaceAll('combined-selection','adjacent-animation-key')
 .replaceAll('N08-COMBINED-SELECTION','N08-ADJACENT-ANIMATION-KEY')
 .replace('PRIVATE_COMPLETE_SELECTION_FUSED_WORKLIST_DIFFERENTIAL_AND_COST','PRIVATE_ADJACENT_ANIMATION_KEY_LAST_INSTANCE_AND_COMPLETE_COST');
const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
replace('Object.entries(arms)','Object.entries({...arms,ProbeBaseline:arms.Baseline,ProbeCandidate:arms.Candidate})');
replace('setup(b){b.onLoad({filter:/viewport-',String.raw`setup(b){if(name.startsWith('Probe'))b.onLoad({filter:/animation-resource-loader\.ts$/},a=>{
 const original=readFileSync(a.path,'utf8'),anchor='  const values = [';assert.equal(original.split(anchor).length,2);
 const probe='  globalThis.__animationKeyCalls??={};globalThis.__animationKeyCalls['+JSON.stringify(name)+']=(globalThis.__animationKeyCalls['+JSON.stringify(name)+']??0)+1;\n';
 return{contents:original.replace(anchor,probe+anchor),loader:'ts',resolveDir:dirname(a.path)};
 });b.onLoad({filter:/viewport-`);
replace('<script src="test.js"></script>','<script src="ProbeBaseline.js"></script><script src="ProbeCandidate.js"></script><script src="test.js"></script>');
const extra=String.raw`
window.verifyKeyFields=()=>{
 const names=['equal-state-change','resource-id','resource-hash','source-path','descriptor-path','source-hash','skin-id','schema','morph','constraints','animation-lod','bone-lod','machine','null-modifiers','bad-source-hash','last-extra','return-key'];
 for(const name of names){
  const results=apis.map(api=>outcome(()=>{
   const raw=structuredClone(snapshot),first=structuredClone(raw.payload.drawables.find(d=>d.animation)),second=structuredClone(first);
   second.id+=':second';second.animation.state.instanceId='animation-instance:second';
   if(name==='resource-id')second.asset.id+=':second';
   if(name==='resource-hash')second.asset.derivedHash='e'.repeat(64);
   if(name==='source-path')second.animation.sourcePath='animations/other.animation.json';
   if(name==='descriptor-path')second.animation.descriptorPath='animations/other.descriptor.json';
   if(name==='source-hash')second.animation.sourceHash='e'.repeat(64);
   if(name==='skin-id')second.animation.skinId+=':second';
   if(name==='schema')second.animation.schemaVersion='1.8.0';
   if(name==='morph')second.morph={different:1};
   if(name==='constraints')second.constraints={constraintPath:'constraints.json',constraintHash:'x',sourceHash:'y'};
   if(name==='animation-lod')second.animationLod={different:1};
   if(name==='bone-lod')second.boneLod={different:1};
   if(name==='machine')second.animation.machine={path:'machine.json',checkpoint:{machineHash:'m',sourceHash:'s'}};
   if(name==='null-modifiers'){second.morph=null;second.constraints=null;}
   if(name==='bad-source-hash')second.animation.sourceHash=1n;
   if(name==='last-extra')second.animation.extraTag='last';
   raw.payload.drawables=[first,second];
   if(name==='return-key'){second.asset.derivedHash='e'.repeat(64);const third=structuredClone(first);third.animation.extraTag='return';raw.payload.drawables.push(third);}
   const owned=admitted(api,raw),result=api.createViewportResourceTargets()(owned,true,'project');
   if(name==='equal-state-change'||name==='last-extra'){
    const selected=JSON.parse(result.animationTargets);check(selected.length===1,'single resource key');check(selected[0].binding.state.instanceId==='animation-instance:second','last instance retained');
    if(name==='last-extra')check(selected[0].binding.extraTag==='last','last extra retained');
   }
   return result;
  }));
  equal(results[0],results[1],'every effective key field '+name);
 }
 return{cases:names.length};
};
window.verifyKeyWork=()=>{
 const results=[ProbeBaseline,ProbeCandidate].map(api=>{
  const raw=admitted(api,structuredClone(snapshot)),frames=api.createViewportFrameSource(raw),content=api.createViewportContentSource(frames,true,'project');
  return content.getSnapshot().selection;
 });
 equal(results[0],results[1],'instrumented complete selection');
 return{baseline:globalThis.__animationKeyCalls.ProbeBaseline,candidate:globalThis.__animationKeyCalls.ProbeCandidate};
};
`;
replace('function makeArms(sameArray){',extra+'\nfunction makeArms(sameArray){');
replace('for(let i=0;i<24;i++)sum+=pass(index,i);values[index]={ms:(performance.now()-start)/24,sum};',
 'for(let i=0;i<240;i++)sum+=pass(index,i%24);values[index]={ms:(performance.now()-start)/240,sum};');
replace(",timing=await w.webContents.executeJavaScript('window.timing()');",
 ",keys=await w.webContents.executeJavaScript('window.verifyKeyFields()'),keyWork=await w.webContents.executeJavaScript('window.verifyKeyWork()'),timing=await w.webContents.executeJavaScript('window.timing()');");
replace('targets,images,complete,timing','targets,images,complete,keys,keyWork,timing');
replace('assert.equal(r.complete.recoveries,120);',
 'assert.equal(r.complete.recoveries,120);assert.equal(r.keys.cases,17);assert.equal(r.keyWork.baseline,128);assert.equal(r.keyWork.candidate,4);');
replace('complete:r.complete,productionChanged:false','complete:r.complete,keys:r.keys,keyWork:r.keyWork,productionChanged:false');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/adjacent-animation-key-check-adapter-')),generated=join(out,'check.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
