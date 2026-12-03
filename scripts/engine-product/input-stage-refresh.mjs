/** Rebind existing bounded host/renderer instrumentation to the current source. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-STAGE-REFRESH.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-stage-refresh-adapter-')),records=[];
function derive(name,source,edit){
  source=resolve(source);let code=readFileSync(source,'utf8');const edits=[];
  const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
  edit(replace);
  code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
  const generated=join(out,name);writeFileSync(generated,code);records.push({source,sha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)});return generated;
}
const queue=derive('queue.mjs','scripts/engine-product/prepare-current-presentation-queue.mjs',replace=>{
  const old="    return{status:'ready',snapshot:pending.input.snapshot,regions:step.value};";
  // Both the exact source match and its instrumented replacement use this return.
  replace(JSON.stringify(old)+', '+JSON.stringify("    (globalThis as any).__n08FenceTrace?.event(14,0,pending.input.snapshot.tick,0);"+old.trimStart()),
    JSON.stringify(old.replace('snapshot:pending.input.snapshot,','snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,'))+', '+JSON.stringify("    (globalThis as any).__n08FenceTrace?.event(14,0,pending.input.snapshot.tick,0);"+old.trimStart().replace('snapshot:pending.input.snapshot,','snapshot:pending.input.snapshot,presentationEpoch:pending.input.presentationEpoch,')));
  const marker="if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){\n const changes=[";
  replace(marker, marker+'\n'+JSON.stringify([
    "  if(!pending){completedPictures.delete(input.canvas);pending={input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)};pendingPresentations.set(input.canvas,pending);}",
    "  if(!pending){(globalThis as any).__n08FenceTrace?.event(11,0,input.snapshot.tick,0);completedPictures.delete(input.canvas);pending={input,scope,stage:'gpu-pending',task:drawWebGl3DTransaction(input,scope+'/'+input.snapshot.sequence+'/'+input.snapshot.tick)};pendingPresentations.set(input.canvas,pending);}",
  ])+',');
});
const host=derive('host.mjs','scripts/engine-product/input-host-stages.mjs',replace=>{
  replace("prepare:'prepare-current-presentation-queue.mjs'",'prepare:'+JSON.stringify(queue));
  replace("contract=resolve('docs/development/contracts/N08-INPUT-HOST-STAGES.json')","contract=resolve('docs/development/contracts/N08-INPUT-STAGE-REFRESH.json')");
  replace("code=code.replace(old,'docs/development/contracts/N08-INPUT-HOST-STAGES.json')","code=code.replace(old,'docs/development/contracts/N08-INPUT-STAGE-REFRESH.json')");
  replace("'input-host-stages','CURRENT120_HOST_INPUT_AND_RENDERER_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'input-stage-refresh','CURRENT120_DIRECT_HOST_AND_RENDERER_CAUSAL_STAGES_NOT_QUALIFICATION'");
});
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,sha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),records},null,2));
await import(pathToFileURL(host).href);
