import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const gatePath=resolve('artifacts/engine-functional/N08/input-game-picking/run-d03pVg/result.json'),gate=JSON.parse(readFileSync(gatePath,'utf8'));
const source=Object.keys(gate.hashes).find(p=>p.includes('input-game-picking-adapter-')&&p.endsWith('capture.mjs'));assert(source);assert.equal(hashFile(source),gate.hashes[source]);const contract=resolve('docs/development/contracts/N08-CURRENT-INPUT-RENDERER-PROFILE.json');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'input-game-picking','ORDINARY_GAME_INPUT_WITHOUT_UNUSED_EDITOR_PICKING_NOT_PHYSICAL_QUALIFICATION'","'current-input-renderer-profile','CURRENT_ALL120_RENDERER_CPU_NOT_LATENCY_QUALIFICATION'");
replace("await evaluate('window.__n08FenceTrace.begin()');","await cdp.call('Profiler.enable');await cdp.call('Profiler.setSamplingInterval',{interval:1000});await cdp.call('Profiler.start');await evaluate('window.__n08FenceTrace.begin()');");
replace('if(index===19){state.presentationInputTrace=',`if(index===119){const cpu=await cdp.call('Profiler.stop');await cdp.call('Profiler.disable');const cpuText=JSON.stringify(cpu.profile);assert(cpu.profile.samples.length>0&&cpu.profile.samples.length<=40000&&Buffer.byteLength(cpuText)<=32*1024*1024);const cpuPath=join(out,'input-renderer-cpu.json');writeFileSync(cpuPath,cpuText);artifacts.push(cpuPath);state.cpu={path:cpuPath,sha256:hashFile(cpuPath),samples:cpu.profile.samples.length,durationMs:(cpu.profile.endTime-cpu.profile.startTime)/1000};state.presentationInputTrace=`);
replace("state.measurement={status:'INPUT_COMPOSED_MARKER_COLLECTED',","state.measurement={cpu:state.cpu,status:'INPUT_COMPOSED_MARKER_COLLECTED',");
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[import.meta.filename,source,gatePath,contract].map(p=>JSON.stringify(p)).join(',')+',');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-renderer-profile-adapter-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
