/** Sample cumulative renderer allocations using the unchanged ordinary input journey. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-input-diagnostics-off.mjs');
const contract=resolve('docs/development/contracts/N08-RENDERER-ALLOCATION-STACKS.json');
for(const [path,hash]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(path),hash,path);
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'renderer-allocation-stacks','FULL120_CUMULATIVE_RENDERER_ALLOCATION_DIAGNOSTIC'");
const start=`state.allocationSampling={samplingInterval:65536,includeObjectsCollectedByMajorGC:true,includeObjectsCollectedByMinorGC:true};
    state.allocationStartBefore=await evaluate('performance.now()');
    await cdp.call('HeapProfiler.startSampling',state.allocationSampling);
    state.allocationStartAfter=await evaluate('performance.now()');
    const count=state.inputMode==='manual'?4:120;`;
const stop=`state.allocationStopBefore=await evaluate('performance.now()');
    const allocationProfile=(await cdp.call('HeapProfiler.stopSampling')).profile;
    state.allocationStopAfter=await evaluate('performance.now()');
    assert(allocationProfile?.samples?.length>0&&allocationProfile.samples.length<=100000);
    const allocationBytes=JSON.stringify({profile:allocationProfile,sampling:state.allocationSampling,startBefore:state.allocationStartBefore,startAfter:state.allocationStartAfter,stopBefore:state.allocationStopBefore,stopAfter:state.allocationStopAfter,forcedGc:false});
    assert(Buffer.byteLength(allocationBytes)<=67108864);
    const allocationPath=join(out,'renderer-allocations.json');writeFileSync(allocationPath,allocationBytes,{flag:'wx'});artifacts.push(allocationPath);
    if(state.inputMode==='continuous')await command('runtime.pause');`;
const anchor="const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-diagnostics-off-adapter-'))";
const patches=[
 ["    const count=state.inputMode==='manual'?4:120;",start],
 ["    if(state.inputMode==='continuous')await command('runtime.pause');",stop],
 ['[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+JSON.stringify(contract)+','],
];
replace(anchor,patches.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/renderer-allocation-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,edits,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
