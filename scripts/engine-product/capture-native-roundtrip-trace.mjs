/** Full original120 inputs/PNGs; bounded host, worker and native observations. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-NATIVE-ROUNDTRIP-TRACE.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));for(const r of spec.sources)assert.equal(hashFile(r.path),r.sha256,r.path);
const source=resolve('artifacts/engine-product/N08/input-game-picking-adapter-Unh3B3/capture.mjs');
const receipt=JSON.parse(readFileSync('artifacts/engine-functional/N08/input-game-picking/run-a7lYZv/result.json','utf8'));assert.equal(hashFile(source),receipt.hashes[source]);
const gatePath=resolve('artifacts/engine-product/N08/input-publication-capture-adapter-2FJ6hG/derivation.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
assert.equal(hashFile(gate.helper),gate.helperSha256);
let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace("'input-game-picking','ORDINARY_GAME_INPUT_WITHOUT_UNUSED_EDITOR_PICKING_NOT_PHYSICAL_QUALIFICATION'","'native-roundtrip-trace','FULL120_NATIVE_WORKER_ROUNDTRIP_DIAGNOSTIC'");
for(const [a,b]of gate.patches.slice(1))replace(a,b);
replace("await evaluate('window.__n08FenceTrace.begin()');",`state.optionalDiagnostics=await evaluate('({fence:typeof window.__n08FenceTrace,gpu:typeof window.__n08GpuBatchTrace,schedule:typeof window.__n08ScheduleTrace,drawControl:typeof window.__n08DrawControl})');assert.deepEqual(state.optionalDiagnostics,{fence:'undefined',gpu:'undefined',schedule:'undefined',drawControl:'undefined'});
assert.equal(state.runningProcesses.nativeIdentities.filter(n=>!n.args.includes('--host-schedule')).length,1);assert.equal(state.runningProcesses.nativeIdentities.filter(n=>n.args.includes('--host-schedule')).length,1);
for(const native of state.runningProcesses.nativeIdentities){if(native.args.includes('--host-schedule'))assert.deepEqual(native.args.slice(1),['--host-schedule']);else assert.deepEqual(native.args.slice(1),['--trace-compound-cost','--trace-compound-after-tick=600']);}
{const trace=await mainCdp.call('Runtime.evaluate',{expression:'globalThis.__n08HostInputTrace.begin()',returnByValue:true});assert(!trace.exceptionDetails,JSON.stringify(trace.exceptionDetails));assert.equal(trace.result.value,true);}`);
replace("if(index===19){state.presentationInputTrace=await evaluate('(()=>{window.__n08FenceTrace.end();return window.__n08FenceTrace.report();})()');assert.equal(state.presentationInputTrace.overflow,0);}",'');
replace('    mainCdp.close();mainCdp=undefined;',`{const trace=await mainCdp.call('Runtime.evaluate',{expression:'globalThis.__n08HostInputTrace.end()',returnByValue:true});assert(!trace.exceptionDetails,JSON.stringify(trace.exceptionDetails));state.hostInputTrace=trace.result.value;assert.equal(state.hostInputTrace.overflow,0);save('host-input-trace',state.hostInputTrace);}
    mainCdp.close();mainCdp=undefined;`);
replace("    for(const name of ['schedule-timeline.json','native-compound-cost.jsonl','native-compound-cost-receipt.json']){const path=join(out,name);assert(existsSync(path));artifacts.push(path);}",`    const nativePath=join(out,'native-roundtrip.json');assert(existsSync(nativePath));artifacts.push(nativePath);state.nativeRoundtrip=read(nativePath);assert.equal(state.nativeRoundtrip.version,'n08-native-roundtrip/1');assert.equal(state.nativeRoundtrip.gc.overflow,0);assert(state.nativeRoundtrip.native.bytes<=65536);assert.equal(state.nativeRoundtrip.native.text.trim().split(String.fromCharCode(10)).length,128);`);
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[source,contract,gatePath,gate.helper].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-roundtrip-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
