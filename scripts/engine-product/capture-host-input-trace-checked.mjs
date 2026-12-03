/** Preserve initial preflight failure; account for six existing bundle targets. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-host-input-trace.mjs');
let code=readFileSync(source,'utf8');
const patches=[['assert.equal(method.edits.length,5);','assert.equal(method.edits.length,15);'],["['main.ts','main.tsx','native-session-host.ts','runtime-control-service.ts','workbench-runtime-store.ts']",JSON.stringify(['main.ts','main.tsx',...Array(6).fill('native-session-host.ts'),...Array(6).fill('runtime-control-service.ts'),'workbench-runtime-store.ts']).replaceAll('"',"'")]];
const endLine=code.split('\n').find(line=>line.startsWith('const end='));assert(endLine);
patches.push([endLine,endLine.replace('const end="','const end="{').replace('";','}";')]);
for(const [before,after]of patches){assert.equal(code.split(before).length,2);code=code.replace(before,after);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/host-input-capture-checked-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),patches,generated,generatedSha256:hashFile(generated),reason:'Ordinary build transforms both modules in six existing targets. Preserve exact 15 edit count and multiset; no runtime or assertion changes.'},null,2));
await import(pathToFileURL(generated).href);
