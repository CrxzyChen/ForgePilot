/** Replay original4200 lifecycle with one bounded256RAF browser diagnostic. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-block128-promoted-window.mjs');
const helper=resolve('scripts/engine-product/cadence-browser-trace-selective.mjs');
let code=readFileSync(source,'utf8');
code=code.replace('N08-BLOCK128-PROMOTED-WINDOW.json','N08-CADENCE-BROWSER-SELECTIVE.json');
code=code.replace("'block128-promoted-window','BLOCK128_PROMOTED_ORDINARY_ORIGINAL4200_WINDOW'","'cadence-browser-selective','PASSIVE256RAF_BROWSER_DIAGNOSTIC_ORIGINAL4200_LIFECYCLE'");
const patches=[
  ["import assert from 'node:assert/strict';","import assert from 'node:assert/strict';\nimport {createCadenceBrowserTrace} from "+JSON.stringify(pathToFileURL(helper).href)+";"],
  ['let child, terminal = false, exitPromise, cdp, normal = false;','let child, terminal = false, exitPromise, cdp, normal = false,cadenceTrace;'],
  ['  let id = 0; const waiting = new Map();','  let id = 0; const waiting = new Map(),notifications=new Map();'],
  ['const value = JSON.parse(event.data), pending = waiting.get(value.id);',"const value = JSON.parse(event.data);if(value.method){notifications.get(value.method)?.(value.params);return;}const pending=waiting.get(value.id);"],
  ['  return { call(method, params = {})',"  return { on(method,listener){assert(!notifications.has(method));notifications.set(method,listener);return()=>notifications.delete(method);},call(method, params = {})"],
  ["assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });","assert(await evaluate('window.__n08BeginDraws()'));cadenceTrace=createCadenceBrowserTrace(cdp,evaluate,out);await cadenceTrace.start();await command('runtime.resume', { continuous: true });"],
  ["      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));","      if(!state.cadenceTrace&&await evaluate('window.__n08Cadence.report().status')==='CAPTURED'){state.cadenceTrace=await cadenceTrace.stop();for(const name of ['cadence-browser-config.json','cadence-browser-trace.json','cadence-browser-result.json','cadence-scalar.json'])artifacts.push(join(out,name));}\n      assert.notEqual(progress.status,'INVALID',JSON.stringify(progress));"],
  ['if (progress.frames >= 160 && !state.runningProcesses)','if (progress.frames >= 160 && state.cadenceTrace && !state.runningProcesses)'],
  ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');","assert(captured, 'DRAW_CAPTURE_TIMEOUT');assert.equal(state.cadenceTrace?.status,'SEALED');"],
  ['[process.argv[1],','[process.argv[1],'+[import.meta.filename,helper].map(p=>JSON.stringify(p)).join(',')+','],
];
const anchor='const out=mkdtempSync';assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,()=>patches.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n')+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cadence-capture-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
