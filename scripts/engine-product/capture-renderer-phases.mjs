import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/runtime-control-capture-adapter-Xf9qG8/capture.mjs'),priorPath=resolve('artifacts/engine-functional/N08/runtime-control-window/run-RajwKn/result.json');
const prior=JSON.parse(readFileSync(priorPath,'utf8'));assert.equal(prior.status,'PASS');assert.equal(hashFile(source),prior.hashes[source]);
const contract=resolve('docs/development/contracts/N08-RENDERER-PHASES.json'),prepare=resolve('scripts/engine-product/prepare-renderer-phases.mjs');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/renderer-phases-capture-adapter-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'runtime-control-window','ORDINARY_TOOLBAR_MENU_CONTROL_AND_GPU_DIAGNOSTIC_NOT_QUALIFICATION'","'renderer-phases','ORDINARY_BOUNDED_CPU_PHASES_AND_GPU_TIMELINE_NOT_QUALIFICATION'");
replace("state.warmupResumed=await command(","assert(await evaluate('window.__n08CpuStart()'));state.warmupResumed=await command(");
replace("saveState();assert.equal(state.warmupRuntime.status,'running',", "state.warmupCpuPath=save('warmup-renderer-phases',await evaluate('window.__n08CpuReport()'));saveState();assert.equal(state.warmupRuntime.status,'running',");
replace("state.measurement={status:'TIMELINE_CAPTURED',",`const phases=await evaluate('window.__n08CpuReport()');assert(Array.isArray(phases)&&phases.length>0&&phases.length<=128);
    for(let i=0;i<phases.length;i++){const row=phases[i];assert(Number.isSafeInteger(row.tick)&&row.tick>=0);if(i)assert(row.tick>=phases[i-1].tick);assert(Number.isFinite(row.elapsedMs)&&row.elapsedMs>=0);for(const group of [row.phases,row.subcosts,row.work]){assert(group&&typeof group==='object');for(const value of Object.values(group))assert(Number.isFinite(value)&&value>=0);}assert(Math.abs(Object.values(row.phases).reduce((a,b)=>a+b,0)-row.elapsedMs)<.001);}
    const cpuPath=save('renderer-phases',phases),stats=values=>{const sorted=values.slice().sort((a,b)=>a-b);return{count:sorted.length,p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};};
    const ordinary=phases.filter(row=>!row.work.retained_picture);assert(ordinary.length>0);const summary={rows:phases.length,ordinary:ordinary.length,elapsed:stats(ordinary.map(r=>r.elapsedMs)),phases:{},subcosts:{}};
    for(const group of ['phases','subcosts'])for(const key of new Set(ordinary.flatMap(r=>Object.keys(r[group]))))summary[group][key]=stats(ordinary.map(r=>r[group][key]??0));
    state.cpuPhases={path:cpuPath,sha256:hashFile(cpuPath),summary,scope:'Terminal128row ring; subcosts overlap phases; no GPU or whole-window qualification'};saveState();
    state.measurement={status:'CPU_PHASES_AND_TIMELINE_CAPTURED',cpuPhases:state.cpuPhases,`);
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,priorPath,contract,prepare].map(p=>JSON.stringify(p)).join(',')+',');
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),priorPath,priorSha256:hashFile(priorPath),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
