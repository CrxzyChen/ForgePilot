import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-cpu-phases/run-BeiAIO/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-cpu-phases-capture-adapter-')&&p.endsWith('capture.mjs'));
assert(source);assert.equal(hashFile(source),gate.hashes[source]);
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-cpu-phases','ORDINARY_INPUT_WITH_BOUNDED_CPU_HOTSPOTS_NOT_QUALIFICATION'", "'input-output-cost','ORDINARY_INPUT_WITH_BOUNDED_OUTPUT_COST_NOT_QUALIFICATION'");
replace('    mainCdp.close();mainCdp=undefined;', `    const outputRows=await evaluate('(()=>{window.__n08OutputCost.end();return window.__n08OutputCost.report();})()');const outputPath=save('input-output-cost',outputRows);state.outputCostRaw=outputPath;saveState();assert(outputRows.length>0&&outputRows.length<=128);
    for(const row of outputRows){assert(Number.isSafeInteger(row.requests)&&row.requests>=0&&row.requests<=4096);assert(typeof row.deferred==='boolean');if(!row.deferred)assert(row.requests===0&&row.fresh===0&&row.bytes===0);assert(Number.isSafeInteger(row.fresh)&&row.fresh>=0&&row.fresh<=256);assert(Number.isSafeInteger(row.bytes)&&row.bytes>=0);for(const [name,value]of Object.entries(row.costs)){assert(['admission','submission','gather','readback','numeric','commit'].includes(name));assert(Number.isFinite(value)&&value>=0);}}
    const fresh=outputRows.filter(r=>r.fresh>0);assert(fresh.length>0);const outputSummary={rows:outputRows.length,fresh:fresh.length,costs:{}};
    for(const key of new Set(fresh.flatMap(r=>Object.keys(r.costs))))outputSummary.costs[key]=stats(fresh.map(r=>r.costs[key]??0));
    state.outputCost={path:outputPath,sha256:hashFile(outputPath),summary:outputSummary,scope:'Terminal128 pool batches; CPU span timing only; no async suspension or full input attribution'};saveState();
    mainCdp.close();mainCdp=undefined;`);
const contract=resolve('docs/development/contracts/N08-INPUT-OUTPUT-COST.json');
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,contract,resolve('scripts/engine-product/prepare-input-output-cost.mjs')].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-output-cost-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
