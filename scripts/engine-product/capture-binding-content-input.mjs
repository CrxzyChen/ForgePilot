/** All original ordinary120 pixel/ledger checks; exact candidate-only edit audit. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-block128-promoted.mjs');
const contract=resolve('docs/development/contracts/N08-BINDING-CONTENT-INPUT.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.hashes))assert.equal(hashFile(p),h,p);
const prepared=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
const method=Object.keys(prepared.artifactHashes).filter(p=>p.endsWith('method.json'))
 .map(p=>JSON.parse(readFileSync(p,'utf8'))).find(p=>p.identity==='n08-studio-window-clock-build-method/1');
assert(method.fullOrdinaryBuild&&['control','candidate'].includes(method.bindingContentMode));
assert(!JSON.stringify(method).includes('MainFrameGpuObserver'));
const edits=method.edits.filter(e=>e.candidate);
if(method.bindingContentMode==='candidate')assert.deepEqual([...new Set(edits.map(e=>e.path.split(/[\\/]/).at(-1)))],['studio-animation-control-cache.ts']);
else assert.equal(edits.length,0);
let code=readFileSync(source,'utf8');
const anchor="const anchor='const out=mkdtempSync';";
const original="assert.equal(method.edits.length,3);\nassert.deepEqual(method.edits.map(r=>r.path.replaceAll('\\\\','/').split('/').at(-1)).sort(),['main.ts','main.tsx','workbench-runtime-store.ts']);";
const guard=`const productEdits=method.edits.filter(e=>e.candidate);assert.equal(method.edits.length-productEdits.length,3);
assert.deepEqual(method.edits.filter(e=>!e.candidate).map(r=>r.path.replaceAll('\\\\','/').split('/').at(-1)).sort(),['main.ts','main.tsx','workbench-runtime-store.ts']);`;
const extra=`assert.equal(code.split(${JSON.stringify(original)}).length,2);code=code.replace(${JSON.stringify(original)},${JSON.stringify(guard)});
patches.push(["'block128-production','ORDINARY120_PRODUCTION_BLOCK128_FULL_UPPER_BOUND'",${JSON.stringify(`'binding-content-input-${method.bindingContentMode}','ORDINARY120_PRIVATE_BINDING_CONTENT_FULL_UPPER_BOUND'`)}]);
`;
assert.equal(code.split(anchor).length,2);code=code.replace(anchor,()=>extra+anchor);
code=code.replace('[import.meta.filename,contract,helper]',`[import.meta.filename,contract,helper,${JSON.stringify(contract)},${JSON.stringify(import.meta.filename)}]`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/binding-content-input-capture-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),
 contract,contractSha256:hashFile(contract),mode:method.bindingContentMode,guard,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
