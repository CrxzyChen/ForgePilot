/** CPU samples without the unrelated GPU and stage trace instrumentation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-INPUT-MINIMAL-CPU.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
const receipt=resolve(spec.sourceReceipt),gate=JSON.parse(readFileSync(receipt,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-diagnostics-off-adapter-')&&p.endsWith('capture.mjs'));
assert(source);assert.equal(hashFile(source),gate.hashes[source]);let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-diagnostics-off','ORDINARY_INPUT_WITHOUT_OPTIONAL_STAGE_PROFILING_NARROW_UPPER_BOUND'","'input-minimal-cpu','RENDERER_CPU_WITHOUT_OPTIONAL_GPU_OR_STAGE_TRACE_NOT_QUALIFICATION'");
replace("    const count=state.inputMode==='manual'?4:120;","    await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});await cdp.call('Profiler.start');\n    const count=state.inputMode==='manual'?4:120;");
replace('    mainCdp.close();mainCdp=undefined;',`    const cpu=await cdp.call('Profiler.stop');await cdp.call('Profiler.disable');const cpuText=JSON.stringify(cpu.profile);assert(cpu.profile.samples.length>0&&cpu.profile.samples.length<=40000&&Buffer.byteLength(cpuText)<=32*1024*1024);const cpuPath=join(out,'input-renderer-cpu.json');writeFileSync(cpuPath,cpuText);artifacts.push(cpuPath);state.cpu={path:cpuPath,sha256:hashFile(cpuPath),samples:cpu.profile.samples.length,durationMs:(cpu.profile.endTime-cpu.profile.startTime)/1000};
    mainCdp.close();mainCdp=undefined;`);
replace("state.measurement={status:'INPUT_COMPOSED_MARKER_COLLECTED',","state.measurement={cpu:state.cpu,status:'INPUT_COMPOSED_MARKER_COLLECTED',");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,receipt,contract].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-minimal-cpu-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),receipt,receiptSha256:hashFile(receipt),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
