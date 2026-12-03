import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-worker-ordinary-profile.mjs');let code=readFileSync(source,'utf8');
const insertion=[
 ["'worker-ordinary-profile-window'","'cadence-phases-window'"],
 ["assert(await evaluate('window.__n08BeginDraws()')); await command('runtime.resume', { continuous: true });","assert(await evaluate('window.__n08BeginDraws()'));await evaluate('window.__n08CadenceBegin()'); await command('runtime.resume', { continuous: true });"],
 ["assert(captured, 'DRAW_CAPTURE_TIMEOUT');", "assert(captured, 'DRAW_CAPTURE_TIMEOUT');state.cadencePhases=await evaluate('window.__n08CadenceEnd()');assert.equal(state.cadencePhases.overflow,0);assert.equal(state.cadencePhases.frames.length,602);"],
];
// Patches are appended to the wrapper's patch list, so original worker checks run first.
const anchor="const anchor='code = code.replace(/(^import';";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`patches.push(...${JSON.stringify(insertion)});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/cadence-phases-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),insertion,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
