/** Ordinary input comparison: no GPU queries or browser tracing. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {lifecycleTransitionPatches} from './lifecycle-transition-scoped-patches.mjs';
const mode=process.argv[6];assert(['control','candidate'].includes(mode));
const contract=resolve('docs/development/contracts/N08-LIFECYCLE-SCOPED-INPUT.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.hashes))assert.equal(hashFile(p),h,p);
const candidateContract=JSON.parse(readFileSync(spec.candidateContract,'utf8'));
for(const[p,h]of Object.entries({...candidateContract.sourceHashes,...candidateContract.implementationHashes}))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/prepare-block128-promoted.mjs');
let code=readFileSync(source,'utf8');
const patches=lifecycleTransitionPatches();
patches['workbench-runtime-store.ts'].push(['  presentationTransition.observe(initial);',
 '  presentationTransition.observe(initial);\n  Object.assign(globalThis,{__n08Transition:presentationTransition});']);
const hook=`  const file = id.split('?')[0];
  const candidatePatches=${JSON.stringify(mode==='candidate'?patches:{})}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];
  if(candidatePatches){code=code.replaceAll('\\r\\n','\\n');for(const[a,b]of candidatePatches){
    assert.equal(code.split(a).length,2,a);edits.push({path:resolve(file),before:a,after:b,candidate:true});code=code.replace(a,()=>b);
  }}`;
const bindings=[import.meta.filename,resolve('scripts/engine-product/lifecycle-transition-scoped-patches.mjs'),
 resolve('scripts/engine-product/runtime-presentation-transition-scoped.candidate.ts'),contract,spec.candidateContract];
const inserts=[
 ["  const file = id.split('?')[0];",hook],
 ["} });\nconst buildSource =","  if(candidatePatches)return code;\n} });\nconst buildSource ="],
 ['const edits = [];','const edits = [];'+bindings.map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('')],
 ['fullOrdinaryBuild: true,',`fullOrdinaryBuild: true, lifecycleTransitionMode:${JSON.stringify(mode)},`],
];
// The promoted builder derives the common profile builder. Apply candidate
// patches before the existing scalar-store instrumentation returns its code.
const extra=inserts.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n');
const profileAnchor='code = code.replace(/';
const outerAnchor='code=code.replace(/';
assert.equal(code.split(outerAnchor).length,2);
code=code.replace(outerAnchor,()=>`const profileAnchor=${JSON.stringify(profileAnchor)};assert.equal(code.split(profileAnchor).length,2);code=code.replace(profileAnchor,()=>${JSON.stringify(extra+'\n')}+profileAnchor);\n`+outerAnchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
 (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/lifecycle-transition-input-build-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({
 mode,source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),
 generated,generatedSha256:hashFile(generated),patches:mode==='candidate'?patches:{},inserts},null,2));
await import(pathToFileURL(generated).href);
