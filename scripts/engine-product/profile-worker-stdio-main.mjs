/** Reuse the bounded main profiler against explicitly supplied current evidence. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
assert.equal(process.argv.length,5,'Expected prepared.json, failed window gate, generated collector');
const receipt=resolve(process.argv[3]),collector=resolve(process.argv[4]);
const source=resolve('scripts/engine-product/profile-studio-engine-main.mjs');
const contract=resolve('docs/development/contracts/N08-WORKER-STDIO-MAIN-CPU.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-stdio-main-profile-adapter-'));
let code=readFileSync(source,'utf8');
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);}
replace("resolve('artifacts/engine-product/N08/engine-profile-collector-ocgUNJ/capture.mjs')",JSON.stringify(collector));
replace("resolve('artifacts/engine-functional/N08/studio-engine-profile-window/run-fTP9TR/result.json')",JSON.stringify(receipt));
replace("resolve('docs/development/contracts/N08-ENGINE-PROFILE-MAIN-CPU.json')",JSON.stringify(contract));
replace("await mainCdp.call('Profiler.start');","state.mainProfilerClockBefore=(await mainCdp.call('Runtime.evaluate',{expression:'({now:performance.now(),origin:performance.timeOrigin})',returnByValue:true})).result.value;await mainCdp.call('Profiler.start');state.mainProfilerClockAfter=(await mainCdp.call('Runtime.evaluate',{expression:'({now:performance.now(),origin:performance.timeOrigin})',returnByValue:true})).result.value;");
replace("await delay(15000);const cpu=", "const activeDeadline=performance.now()+15000;let activePolls=0;while(performance.now()<activeDeadline){await delay(100);activePolls++;if(await evaluate('window.__n08RuntimeStatus')==='paused')break;}state.activeProfilePolls=activePolls;const cpu=");
replace('const generated=join(out,',`code=code.replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+${JSON.stringify([source,import.meta.filename].map(p=>JSON.stringify(p)).join(',')+',')});
const generated=join(out,`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'profile.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),collector,collectorSha256:hashFile(collector),receipt,receiptSha256:hashFile(receipt),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
