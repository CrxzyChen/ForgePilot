import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/presentation-load-control/run-r2Xdr2/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
assert.equal(gate.status,'PASS');assert.deepEqual(gate.changedInputs,[]);
const source=Object.keys(gate.hashes).find(p=>p.includes('presentation-load-capture-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);
const probe=resolve('scripts/engine-product/read-owned-process-scheduling.py'),contract=resolve('docs/development/contracts/N08-NATIVE-SCHEDULING-STATE.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'presentation-load-control','CONTROLLED_PRESENTATION_LOAD_DIAGNOSTIC_NOT_PERFORMANCE_ACCEPTANCE'","'native-scheduling-state','READ_ONLY_PAUSED_SCHEDULING_METADATA_NOT_PERFORMANCE_ACCEPTANCE'");
const helper=`
    const scheduling=(label,processes)=>{const request=save('scheduling-'+label+'-request',{version:'owned-native-scheduling-request/1',processes:processes.nativeIdentities.map(r=>({pid:r.pid,birth:r.birth}))});const result=JSON.parse(execFileSync('python',[${JSON.stringify(probe)},request],{encoding:'utf8',windowsHide:true,timeout:20000}));assert.equal(result.status,'MEASURED');save('scheduling-'+label,result);return result;};
    state.scheduling={before:scheduling('before',state.initialProcesses)};
`;
replace('state.mode="draw";state.initialProcesses=snapshot();','state.mode="draw";state.initialProcesses=snapshot();'+helper);
replace("state.finalRuntime=await command('runtime.read_state');assert.equal(state.finalRuntime.status,'paused');","state.finalRuntime=await command('runtime.read_state');assert.equal(state.finalRuntime.status,'paused');state.scheduling.after=scheduling('after',snapshot());");
replace("mode:state.mode,control:state.control,runtimeOutcome:state.runtimeOutcome","mode:state.mode,scheduling:state.scheduling,control:state.control,runtimeOutcome:state.runtimeOutcome");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,probe,contract,source,gatePath].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-scheduling-capture-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),probe,probeSha256:hashFile(probe),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
