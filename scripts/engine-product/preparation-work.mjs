/** Reuse passive scheduler/fence probes, adding only bounded preparation marks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv.splice(2,1)[0];assert(['prepare','capture'].includes(mode));
const contract=resolve('docs/development/contracts/N08-PREPARATION-WORK.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const o='(globalThis as any).__n08Cadence';
const mark=name=>`${o}?.event(${JSON.stringify(name)},n08WorkId);`;
const patches={
 'webgl3d-renderer.ts':[
  ["function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{",`function* drawWebGl3DTransaction(input:WebGl3DInput,asyncIdentity?:string):Generator<PresentationYield,WebGlHitRegion[],void>{const n08WorkId=${o}?.next()??0;${o}?.event('work-start',n08WorkId,input.snapshot.tick);`],
  ['  const pixelWidth = Math.max(1, Math.round(width * pixelRatio));',mark('materials-end')+'  const pixelWidth = Math.max(1, Math.round(width * pixelRatio));'],
  ['  const demand=snapshot.payload.controller?prepareWebGlControllerDemand(',mark('demand-start')+'  const demand=snapshot.payload.controller?prepareWebGlControllerDemand('],
  ['  if(demand){',mark('demand-end')+'  if(demand){'],
  ['    const prepared=snapshot.payload.controller',mark('controller-start')+'    const prepared=snapshot.payload.controller'],
  ['    for(const[id,binding]of prepared)',mark('controller-end')+'    for(const[id,binding]of prepared)'],
 ],
 'selected-skin-model-resource.ts':[
  ['  if(requests.length>4096)throw Error',`  const n08WorkId=${o}?.next()??0;${mark('skin-start')}if(requests.length>4096)throw Error`],
  ['  const state=plans[0]?.state;',mark('skin-plans-end')+'  const state=plans[0]?.state;'],
  ['    const candidate=state.pool.beginAsyncInstancedBatch(skins,identity,gpuAllowance);',mark('output-start')+'    const candidate=state.pool.beginAsyncInstancedBatch(skins,identity,gpuAllowance);'+mark('output-end')],
  ["if(result.status==='ready'){leases=result.value;break;}",`if(result.status==='ready'){${mark('output-ready')}leases=result.value;break;}`],
 ],
};
const source=resolve(mode==='prepare'?'scripts/engine-product/prepare-cadence-window.mjs':'scripts/engine-product/check-studio-engine-profile.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});}
if(mode==='prepare'){
 replace("resolve('docs/development/contracts/N08-CADENCE-BROWSER-WINDOW.json')",JSON.stringify(contract));
 for(const[file,rows]of Object.entries(patches)){
  let original=readFileSync(resolve('studio/electron/renderer',file),'utf8');
  for(const[a,b]of rows){assert.equal(original.split(a).length,2,a);original=original.replace(a,()=>b);}
 }
 replace('const hook=',`for(const[file,rows]of Object.entries(${JSON.stringify(patches)})){(patches[file]??=[]).push(...rows);}\nconst hook=`);
}else{
 const additions=[
  ["      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));",`      if(progress.frames>=600&&!state.preparationStart){state.preparationStart={frames:progress.frames,nativeTick:progress.nativeTick};await evaluate('window.__n08Cadence.begin()');}
      if(state.preparationStart&&!state.preparationWork&&await evaluate('window.__n08Cadence.report().status')==='CAPTURED'){state.preparationWork=await evaluate('window.__n08Cadence.report()');assert.equal(state.preparationWork.frames,256);assert.equal(state.preparationWork.overflow,0);save('preparation-work',state.preparationWork);}
      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));`],
  ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');","assert(captured, 'DRAW_CAPTURE_TIMEOUT');assert.equal(state.preparationWork?.status,'CAPTURED');"],
  ["'studio-engine-profile-window', 'CURRENT_ENGINE_LOAD_600_WARM_3600_MEASURED_NOT_FULL_QUALIFICATION'","'preparation-work','PASSIVE256RAF_CPU_PHASES_AND_FENCE_OBSERVATIONS_NOT_QUALIFICATION'"],
  ['[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${JSON.stringify(import.meta.filename)},${JSON.stringify(contract)},`],
 ];
 replace('code = code.replace(/',additions.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\ncode = code.replace(/');
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/preparation-work-'+mode+'-')),generated=join(out,mode+'.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
