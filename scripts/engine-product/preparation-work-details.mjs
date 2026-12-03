/** Refine the two measured leading preparation phases without changing work. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-PREPARATION-WORK-DETAILS.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/preparation-work.mjs');
let code=readFileSync(source,'utf8');
const o='(globalThis as any).__n08Cadence';
const mark=n=>`${o}?.event(${JSON.stringify(n)},n08DetailId);`;
const additions={
 'webgl-controller-model-resource.ts':[
  [' const packet=packetFor(raw,session,tick),resource=',` const n08DetailId=${o}?.next()??0;${mark('demand-enter')}const packet=packetFor(raw,session,tick),resource=`],
  [' let frames=demandFrames.get(raw);',mark('demand-admission')+' let frames=demandFrames.get(raw);'],
  [' const bounds=new Map<string,RenderBounds>(),needed=',mark('demand-palette')+' const bounds=new Map<string,RenderBounds>(),needed='],
  [' for(const request of requests){const mask=test(',mark('demand-bounds')+' for(const request of requests){const mask=test('],
  [' const result={frame,bounds,needed,work:',mark('demand-visibility')+' const result={frame,bounds,needed,work:'],
 ],
 'selected-skin-output-pool.ts':[
  ["    if(this.disposed)throw Error('SELECTED_SKIN_POOL_DISPOSED');",`    const n08DetailId=${o}?.next()??0;${mark('pool-enter')}if(this.disposed)throw Error('SELECTED_SKIN_POOL_DISPOSED');`],
  ['    let existingGrowth=0;',mark('pool-admission')+'    let existingGrowth=0;'],
  ['    const holds:SelectedSkinLease[]=[];',mark('pool-budget')+'    const holds:SelectedSkinLease[]=[];'],
  ['      if(pending.some(row=>row.plan.morph)){',mark('pool-setup')+'      if(pending.some(row=>row.plan.morph)){'],
  ['      if(deferred&&needed){',mark('pool-deformation')+'      if(deferred&&needed){'],
  ['        certificate.enqueue(',mark('pool-gather')+'        certificate.enqueue('],
  ['      if(deferred){this.pendingPayload=',mark('pool-certificate')+'      if(deferred){this.pendingPayload='],
 ],
};
for(const[file,patches]of Object.entries(additions)){
 let original=readFileSync(resolve('studio/electron/renderer',file),'utf8');
 for(const[a,b]of patches){assert.equal(original.split(a).length,2,a);original=original.replace(a,()=>b);}
}
const anchor='const source=resolve(mode===';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`for(const[file,rows]of Object.entries(${JSON.stringify(additions)})){(patches[file]??=[]).push(...rows);}\n`+anchor);
code=code.replace("'preparation-work','PASSIVE256RAF_CPU_PHASES_AND_FENCE_OBSERVATIONS_NOT_QUALIFICATION'","'preparation-work-details','PASSIVE256RAF_OUTPUT_AND_DEMAND_DETAILS_NOT_QUALIFICATION'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/preparation-details-adapter-')),generated=join(out,'run.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),additions,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
