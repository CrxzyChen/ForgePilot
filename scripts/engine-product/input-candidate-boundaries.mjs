/** Exact current-source candidate starts and readiness on existing callbacks. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const mode=process.argv[2];assert(['prepare','capture'].includes(mode));process.argv.splice(2,1);
const contract=resolve('docs/development/contracts/N08-INPUT-CANDIDATE-BOUNDARIES.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
const source=resolve('scripts/engine-product',mode==='prepare'?'prepare-current-presentation-queue.mjs':'capture-current-presentation-queue.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('docs/development/contracts/N08-CURRENT-PRESENTATION-QUEUE.json','docs/development/contracts/N08-INPUT-CANDIDATE-BOUNDARIES.json');
if(mode==='prepare'){
 const anchor="if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')){\n const changes=[\n";
 const extra=[
  ["  if(!pending){completedPictures.delete(input.canvas);pending={input,scope,stage:'gpu-pending'", "  if(!pending){(globalThis as any).__n08FenceTrace?.event(24,1,input.snapshot.tick,0);completedPictures.delete(input.canvas);pending={input,scope,stage:'gpu-pending'"],
  ["    if(!step.done&&step.value==='draw-ready')step=pending.task.next();", "    if(!step.done&&step.value==='draw-ready'){(globalThis as any).__n08FenceTrace?.event(25,1,pending.input.snapshot.tick,0);step=pending.task.next();}"],
 ];
 replace(anchor,anchor+extra.map(row=>'  '+JSON.stringify(row)+',').join('\n')+'\n');
}else{
 replace("'current-presentation-queue','FULL120_CURRENT_SOURCE_CALLBACK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'", "'input-candidate-boundaries','FULL120_CANDIDATE_START_READY_PUBLICATION_DIAGNOSTIC_NOT_QUALIFICATION'");
}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-candidate-boundaries-adapter-')),generated=join(out,mode+'.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
