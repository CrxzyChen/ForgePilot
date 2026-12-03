import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const gatePath = resolve('artifacts/engine-functional/N08/input-game-picking/run-vrKtuz/result.json');
const gate = JSON.parse(readFileSync(gatePath, 'utf8'));
const source = Object.keys(gate.hashes).find(p => p.includes('input-game-picking-adapter-') && p.endsWith('capture.mjs'));
assert(source); assert.equal(hashFile(source), gate.hashes[source]);
const contract = resolve('docs/development/contracts/N08-INPUT-CPU-PHASES.json');
let code = readFileSync(source, 'utf8'); const edits = [];
function replace(before, after) { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({ before, after }); }
replace("'input-game-picking','ORDINARY_GAME_INPUT_WITHOUT_UNUSED_EDITOR_PICKING_NOT_PHYSICAL_QUALIFICATION'", "'input-cpu-phases','ORDINARY_INPUT_WITH_BOUNDED_CPU_HOTSPOTS_NOT_QUALIFICATION'");
replace('    state.inputRendererTimes=[];', "    assert(await evaluate('window.__n08CpuStart()'));state.inputRendererTimes=[];");
replace('    mainCdp.close();mainCdp=undefined;', `    const phases=await evaluate('window.__n08CpuReport()');assert(Array.isArray(phases)&&phases.length>0&&phases.length<=128);
    for(let i=0;i<phases.length;i++){const row=phases[i];assert(Number.isSafeInteger(row.tick)&&row.tick>=0);if(i)assert(row.tick>=phases[i-1].tick);assert(Number.isFinite(row.elapsedMs)&&row.elapsedMs>=0);for(const group of [row.phases,row.subcosts,row.work]){assert(group&&typeof group==='object');for(const value of Object.values(group))assert(Number.isFinite(value)&&value>=0);}assert(Math.abs(Object.values(row.phases).reduce((a,b)=>a+b,0)-row.elapsedMs)<.001);}
    const cpuPath=save('input-cpu-phases',phases),stats=values=>{const sorted=values.slice().sort((a,b)=>a-b);return{count:sorted.length,p50:sorted[Math.ceil(sorted.length*.5)-1],p95:sorted[Math.ceil(sorted.length*.95)-1],max:sorted.at(-1)};};
    const ordinary=phases.filter(row=>!row.work.retained_picture);assert(ordinary.length>0);const summary={rows:phases.length,ordinary:ordinary.length,elapsed:stats(ordinary.map(r=>r.elapsedMs)),phases:{},subcosts:{}};
    for(const group of ['phases','subcosts'])for(const key of new Set(ordinary.flatMap(r=>Object.keys(r[group]))))summary[group][key]=stats(ordinary.map(r=>r[group][key]??0));
    state.cpuPhases={path:cpuPath,sha256:hashFile(cpuPath),summary,scope:'Terminal128 completed frames; subcosts overlap phases; no GPU duration or full input cohort attribution'};saveState();
    mainCdp.close();mainCdp=undefined;`);
replace('[process.argv[1],import.meta.filename,', '[process.argv[1],import.meta.filename,' + [import.meta.filename, source, gatePath, contract, resolve('scripts/engine-product/prepare-input-cpu-phases.mjs')].map(p => JSON.stringify(p)).join(',') + ',');
const out = mkdtempSync(resolve('artifacts/engine-product/N08/input-cpu-phases-capture-adapter-')), generated = join(out, 'capture.mjs');
writeFileSync(generated, code);
writeFileSync(join(out, 'derivation.json'), JSON.stringify({ source, sourceSha256: hashFile(source), contract, contractSha256: hashFile(contract), edits, generated, generatedSha256: hashFile(generated) }, null, 2));
await import(pathToFileURL(generated).href);
