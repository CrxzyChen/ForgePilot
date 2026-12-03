/** Reuse the verified partial-window lifecycle while reading bounded phase rows. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('artifacts/engine-product/N08/engine-profile-renderer-adapter-NglVIO/capture.mjs');
const priorPath=resolve('artifacts/engine-functional/N08/studio-engine-profile-renderer-cpu/run-4OGM54/result.json'),prior=JSON.parse(readFileSync(priorPath,'utf8'));
assert.equal(prior.status,'PASS');assert.deepEqual(prior.changedInputs,[]);assert.equal(hashFile(source),prior.hashes[source]);
const contract=resolve('docs/development/contracts/N08-PRESENTATION-PHASES.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/presentation-phases-collector-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'studio-engine-profile-renderer-cpu','ORDINARY_RENDERER_CPU_DIAGNOSTIC_NOT_QUALIFICATION'","'studio-presentation-phases','ORDINARY_CPU_PHASE_AND_YIELD_WAIT_DIAGNOSTIC_NOT_QUALIFICATION'");
replace("id:'ordinary-'+p.profile.preset+'-fifteen-second-renderer-cpu-profile'","id:'ordinary-'+p.profile.preset+'-fifteen-second-presentation-phases'");
replace("await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});await cdp.call('Profiler.start');","assert.equal(p.profile.presentationPhases,'bounded-existing-128rows-with-yield-wall-time');assert(await evaluate('window.__n08BeginPresentationPhases()'));");
const start=code.indexOf("    await delay(15000);const cpu="),end=code.indexOf('    state.profileRuntime=',start);assert(start>0&&end>start);
replace(code.slice(start,end),`    await delay(15000);const phases=await evaluate('window.__n08PresentationPhases()');
    assert(phases.rows.length>0&&phases.rows.length<=128);for(const row of phases.rows){assert(Number.isFinite(row.waitMs)&&row.waitMs>=0);assert(Number.isFinite(row.elapsedMs)&&row.elapsedMs>=0);}
    const phasePath=join(out,'presentation-phases.json');writeFileSync(phasePath,JSON.stringify(phases,null,2));artifacts.push(phasePath);state.phases={path:phasePath,sha256:hashFile(phasePath),samples:phases.rows.length};saveState();
`);
replace('cpu:state.cpu,','phases:state.phases,');
replace('Renderer V8 sample weights only; overload preserved; no4200 qualification.','Existing bounded CPU phases exclude suspended time; waitMs includes scheduling and async transaction wait, not GPU time; no4200 qualification.');
replace('[process.argv[1],import.meta.filename,',`[process.argv[1],import.meta.filename,${JSON.stringify(source)},${JSON.stringify(contract)},${JSON.stringify(priorPath)},`);
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),edits},null,2));
await import(pathToFileURL(generated).href);
