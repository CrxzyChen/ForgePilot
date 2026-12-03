/** Reuse the texture/view-only assertions with current sources and explicit early preparation. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-render-worker-channel.mjs');
const hostSource=resolve('scripts/engine-product/render-worker-channel-capture.mjs');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-ack-mixed-adapter-'));
const host=join(out,'host.mjs'),edits=[];
let hostCode=readFileSync(hostSource,'utf8');
const before='canvas:surface,identity,assets,createWorker:';assert.equal(hostCode.split(before).length,2);
hostCode=hostCode.replace(before,'canvas:surface,identity,assets,prepareBeforeAck:true,createWorker:');
hostCode=hostCode.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(resolve(dirname(hostSource),p).replaceAll('\\','/')));
writeFileSync(host,hostCode);
let code=readFileSync(source,'utf8');
const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push({before:a,after:b});};
replace("host=resolve('scripts/engine-product/render-worker-channel-capture.mjs')",`host=${JSON.stringify(host)}`);
// Drop historical EngineViewport and historical renderer substitutions. The
// remaining onLoad observes current direct input without changing its behavior.
const start=code.indexOf("api.onLoad({filter:/EngineViewport"),end=code.indexOf("api.onLoad({filter:/webgl3d-renderer",start);
assert(start>0&&end>start);const removed=code.slice(start,end);replace(removed,'');
const native=resolve('artifacts/engine-product/N08/native-run-loop-build-cvar3hkh/game-runtime.exe');
assert.equal(hashFile(native),'5baae3f9393c79f557c55c9d25c9a03509709efca5e1cb63f1ec3e3e2d043471');
code=code.replaceAll("'target/debug/game-runtime.exe'",JSON.stringify(native));
replace("'render-worker-channel','ACTUAL_PRODUCTION_CHANNEL_MIXED_PIXELS_AND_VIEW_ONLY_IDENTITY'","'worker-ack-mixed','CURRENT_PRIVATE_OPT_IN_MIXED_PIXELS_AND_VIEW_ONLY_IDENTITY'");
replace('[import.meta.filename,source,probeOriginal,contract,',`[import.meta.filename,${[import.meta.filename,source,hostSource,host,resolve('docs/development/contracts/N08-WORKER-PREPARATION-BEFORE-ACK.json'),resolve(dirname(native),'result.json')].map(p=>JSON.stringify(p)).join(',')},source,probeOriginal,contract,`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'check.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),hostSource,hostSourceSha256:hashFile(hostSource),host,hostSha256:hashFile(host),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
