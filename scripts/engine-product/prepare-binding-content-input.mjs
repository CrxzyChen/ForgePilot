/** Build the same ordinary entry with exactly one isolated cache replacement. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
import {bindingContentPatches} from './binding-content-patches.mjs';
const mode=process.argv[6];assert(['control','candidate'].includes(mode));
const contract=resolve('docs/development/contracts/N08-BINDING-CONTENT-INPUT.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.hashes))assert.equal(hashFile(p),h,p);
const source=resolve('scripts/engine-product/prepare-block128-promoted.mjs');let code=readFileSync(source,'utf8');
const candidateCode=readFileSync(spec.candidate,'utf8');
const patches=mode==='candidate'?{'studio-animation-control-cache.ts':bindingContentPatches}:{};
const hook=`  const file = id.split('?')[0];
  const candidatePatches=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];
  if(candidatePatches){code=code.replaceAll('\\r\\n','\\n');for(const[a,b]of candidatePatches){
    assert.equal(code.split(a).length,2,a);edits.push({path:resolve(file),before:a,after:b,candidate:true});code=code.replace(a,()=>b);
  }assert.equal(code,${JSON.stringify(candidateCode)},'CANDIDATE_SOURCE_DIFFERS_FROM_LOCAL_TEST');}`;
const bindings=[import.meta.filename,resolve('scripts/engine-product/binding-content-patches.mjs'),contract,spec.candidate];
const inserts=[
 ["  const file = id.split('?')[0];",hook],
 ["} });\nconst buildSource =","  if(candidatePatches)return code;\n} });\nconst buildSource ="],
 ['const edits = [];','const edits = [];'+bindings.map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('')],
 ['fullOrdinaryBuild: true,',`fullOrdinaryBuild: true, bindingContentMode:${JSON.stringify(mode)},`],
];
const extra=inserts.map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n');
const inner='code = code.replace(/',outer='code=code.replace(/';
assert.equal(code.split(outer).length,2);
code=code.replace(outer,()=>`const inner=${JSON.stringify(inner)};assert.equal(code.split(inner).length,2);code=code.replace(inner,()=>${JSON.stringify(extra+'\n')}+inner);\n`+outer);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/binding-content-input-build-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({mode,source,sourceSha256:hashFile(source),
 contract,contractSha256:hashFile(contract),patches,inserts,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
