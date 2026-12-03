/** Run unchanged palette assertions with the fresh installed-contract fixture. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const fresh='artifacts/engine-functional/R15/controller-project-admission/run-mSilBi/result.json';
const out=mkdtempSync(resolve('artifacts/engine-product/N08/inverse-assert-original-adapter-'));
for(const[source,prior]of [['scripts/engine/check-r15-controller-palette.ts','artifacts/engine-functional/R15/controller-project-admission/run-H94lNr/result.json'],['scripts/engine-product/check-palette-admission.mjs','artifacts/engine-functional/R15/controller-project-admission/run-O8E07l/result.json']]){
 let code=readFileSync(source,'utf8');assert.equal(code.split(prior).length,2);code=code.replace(prior,fresh);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,source.endsWith('.ts')?'original.ts':'admission.mjs');writeFileSync(generated,code);
 writeFileSync(generated+'.derivation.json',JSON.stringify({source,sourceSha256:hashFile(source),prior,fresh,freshSha256:hashFile(fresh),generated,generatedSha256:hashFile(generated),scope:'Only prerequisite path changes; original assertions unchanged.'},null,2));
 await import(pathToFileURL(generated).href);
}
