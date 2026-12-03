/** Current source completed-frame CPU phases; no browser or V8 CPU trace. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-current-presentation-queue.mjs');
const contract=resolve('docs/development/contracts/N08-INSTANCE-RESOURCE-PHASES-ANCHORS.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256,row.path);
let code=readFileSync(source,'utf8');
assert.equal(code.split('N08-CURRENT-PRESENTATION-QUEUE.json').length,2);
code=code.replace('N08-CURRENT-PRESENTATION-QUEUE.json','N08-INSTANCE-RESOURCE-PHASES-ANCHORS.json');
code=code.replace("'current-presentation-queue','FULL120_CURRENT_SOURCE_CALLBACK_QUEUE_DIAGNOSTIC_NOT_QUALIFICATION'","'instance-resource-phases','EXACT_INSTANCE_TERMINAL128_RESOURCE_CPU_PHASES_NOT_QUALIFICATION'");
const patches=[
 ['    state.inputRendererTimes=[];', "    assert(await evaluate('window.__n08CpuStart()'));state.inputRendererTimes=[];"],
 ['    mainCdp.close();mainCdp=undefined;', `    const phases=await evaluate('window.__n08CpuReport()');assert(Array.isArray(phases)&&phases.length===128);
    for(let i=0;i<phases.length;i++){const row=phases[i];assert(Number.isSafeInteger(row.tick)&&row.tick>=0);if(i)assert(row.tick>=phases[i-1].tick);assert(Number.isFinite(row.elapsedMs)&&row.elapsedMs>=0);for(const group of [row.phases,row.subcosts,row.work]){assert(group&&typeof group==='object');for(const value of Object.values(group))assert(Number.isFinite(value)&&value>=0);}assert(Math.abs(Object.values(row.phases).reduce((a,b)=>a+b,0)-row.elapsedMs)<.001);}
    const cpuPath=save('input-cpu-phases',phases),stats=values=>{const sorted=values.slice().sort((a,b)=>a-b);return{count:sorted.length,p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1),total:sorted.reduce((a,b)=>a+b,0)};};
    const ordinary=phases.filter(row=>!row.work.retained_picture);assert(ordinary.length>0);const summary={rows:phases.length,ordinary:ordinary.length,elapsed:stats(ordinary.map(r=>r.elapsedMs)),phases:{},subcosts:{},work:{}};
    for(const group of ['phases','subcosts','work'])for(const key of new Set(ordinary.flatMap(r=>Object.keys(r[group]))))summary[group][key]=stats(ordinary.map(r=>r[group][key]??0));
    state.cpuPhases={path:cpuPath,sha256:hashFile(cpuPath),summary,scope:'Terminal128 completed frames; active CPU wall spans exclude yield waits. Subcosts overlap phases. Not GPU duration or first20browser trace cohort.'};saveState();
    mainCdp.close();mainCdp=undefined;`],
];
const anchor='const out=mkdtempSync';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,patches.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+anchor);
code=code.replace('[import.meta.filename,source,receipt,contract]','[import.meta.filename,source,receipt,contract,'+JSON.stringify(import.meta.filename)+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/retained-preparation-cpu-capture-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
