/** Full120 original pixels with first20 bounded completed-frame costs. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-current-presentation-queue.mjs'),contract=resolve('docs/development/contracts/N08-TARGET-RESOURCE-PARTS.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));for(const row of spec.sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');
assert.equal(code.split('N08-CURRENT-PRESENTATION-QUEUE.json').length,2);code=code.replace('N08-CURRENT-PRESENTATION-QUEUE.json','N08-TARGET-RESOURCE-PARTS.json');
code=code.replace("'current-presentation-queue','FULL120_CURRENT_SOURCE_CALLBACK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'target-resource-parts','FIRST20_EXACT_INSTANCE_RESOURCE_PARTS_FULL120_PIXELS'");
const gate=JSON.parse(readFileSync(spec.publicationCaptureDerivation,'utf8'));
const patches=[...gate.patches.slice(1),
 ['    state.inputRendererTimes=[];',"    assert(await evaluate('window.__n08CpuStart()'));state.inputRendererTimes=[];"],
 ['if(index===119){state.presentationInputTrace=',"if(index===19){const rows=await evaluate('window.__n08CpuReport()');assert(Array.isArray(rows)&&rows.length>0&&rows.length<=128);state.targetPreparationCosts={path:save('target-preparation-costs',rows),rows:rows.length,inputs:20};}if(index===119){state.presentationInputTrace="],
];
const anchor='const out=mkdtempSync';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+anchor);
code=code.replace('[import.meta.filename,source,receipt,contract]','[import.meta.filename,source,receipt,contract,'+[import.meta.filename,resolve('scripts/engine-product/input-publication-gate.mjs')].map(p=>JSON.stringify(p)).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/target-preparation-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),patches},null,2));
await import(pathToFileURL(generated).href);
