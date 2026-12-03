import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {hashFile} from '../engine/evidence.ts';
import {createReactPhaseObserver} from './react-phase-observer.mjs';
const contract=resolve('docs/development/contracts/N08-REACT-PHASE-WORK.json');
for(const[p,h]of Object.entries(JSON.parse(readFileSync(contract,'utf8')).sourceHashes))assert.equal(hashFile(p),h,p);
const path=resolve('node_modules/react-dom/cjs/react-dom-client.production.js');
const names=['performWorkOnRoot','renderRootSync','renderRootConcurrent','commitRoot','flushMutationEffects','flushLayoutEffects','flushPassiveEffects','updateSyncExternalStore','checkIfSnapshotChanged','updateStoreInstance'];
const original=readFileSync(path,'utf8'),tree=ts.createSourceFile(path,original,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),patches=[],found=[];
function visit(node){
 if(ts.isFunctionDeclaration(node)&&node.name&&names.includes(node.name.text)){
  assert(node.body);const name=node.name.text;found.push(name);
  patches.push({at:node.body.getStart(tree)+1,text:`\nconst __n08PhaseToken=globalThis.__n08ReactPhase?.enter(${JSON.stringify(name)});try{\n`});
  patches.push({at:node.body.end-1,text:`\n}finally{globalThis.__n08ReactPhase?.leave(${JSON.stringify(name)},__n08PhaseToken);}\n`});
 }
 ts.forEachChild(node,visit);
}
visit(tree);assert.deepEqual(new Set(found),new Set(names));assert.equal(found.length,names.length);let changed=original;
for(const p of patches.sort((a,b)=>b.at-a.at))changed=changed.slice(0,p.at)+p.text+changed.slice(p.at);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/react-phase-build-adapter-')),target=join(out,'react-dom-client.production.js');writeFileSync(target,changed);
const observer=`\nObject.assign(globalThis,{__n08ReactPhase:(${createReactPhaseObserver.toString()})(()=>performance.now(),${JSON.stringify(names)})});\n`;
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const hook=`if(resolve(file)===${JSON.stringify(path)}){const target=${JSON.stringify(target)};assert.equal(hashFile(target),${JSON.stringify(hashFile(target))});bindings[target]=hashFile(target);edits.push({path:resolve(file),instrumented:target,functions:${JSON.stringify(names)}});return readFileSync(target,'utf8');}\n`;
const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(observer)+';')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),path,sourceHash:hashFile(path),target,targetHash:hashFile(target),functions:names,observer,observerSource:resolve('scripts/engine-product/react-phase-observer.mjs'),observerHash:hashFile('scripts/engine-product/react-phase-observer.mjs'),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
