import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-ordinary-frame-chain.mjs');
let code=readFileSync(source,'utf8');const changes=[
 ['N08-ORDINARY-FRAME-CHAIN.json','N08-ORDINARY-FRAME-PREPARATION.json'],
 ['ordinary-frame-chain-observer.mjs','ordinary-frame-preparation-observer.mjs'],
 ['const bound=[import.meta.filename,contract,observer,manifestPath,manifest.candidate];',`const bound=[import.meta.filename,contract,observer,manifestPath,manifest.candidate,${JSON.stringify(import.meta.filename)},${JSON.stringify(source)},resolve('scripts/engine-product/ordinary-frame-chain-observer.mjs')];`],
];
for(const[a,b]of changes){assert.equal(code.split(a).length,2);code=code.replace(a,()=>b);}
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/ordinary-frame-preparation-build-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),changes,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
