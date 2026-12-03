import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-tail-trace/run-ircKR0/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-tail-trace-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("'input-tail-trace','ALL120_INPUT_STAGE_DIAGNOSTIC_NOT_PERFORMANCE_QUALIFICATION'","'selected-validation-phases','ORDINARY_SELECTED_VALIDATION_CALLBACKS_NOT_INPUT_QUALIFICATION'");
replace("await evaluate('window.__n08FenceTrace.begin()');","await evaluate('window.__n08FenceTrace.begin();window.__n08SelectedValidation.start()');");
replace('    mainCdp.close();mainCdp=undefined;',`    const rows=await evaluate('window.__n08SelectedValidation.report()');const phasePath=save('selected-validation-phases',rows);state.selectedValidation={path:phasePath,sha256:hashFile(phasePath)};saveState();assert(rows.length>0&&rows.length<=2048);
    assert(state.presentationInputTrace.gpu.rows.length>0,'Original GPU timing hooks must remain active');
    for(const r of rows){assert(Number.isFinite(r.start)&&r.start>=0&&r.end>=r.start);assert(Math.abs(r.end-r.start-r.elapsedMs)<.001);assert(Math.abs(Object.values(r.costs).reduce((a,b)=>a+b,0)-r.elapsedMs)<.001);for(const v of Object.values(r.costs))assert(Number.isFinite(v)&&v>=0);for(const v of Object.values(r.work))assert(Number.isSafeInteger(v)&&v>=0);assert.equal(r.work.failed,0);assert(r.work.completed<=1);assert.equal(r.work.readbackBytes,r.work.numericBytes);}
    mainCdp.close();mainCdp=undefined;`);
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,resolve('docs/development/contracts/N08-SELECTED-VALIDATION-PHASES.json'),resolve('scripts/engine-product/prepare-selected-validation-phases.mjs'),resolve('scripts/engine-product/selected-validation-observer.mjs')].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/selected-validation-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
