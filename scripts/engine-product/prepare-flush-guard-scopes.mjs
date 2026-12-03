/** Instrument isolated copies of installed React and Studio selectors. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join,basename} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-FLUSH-GUARD-SCOPES.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/flush-guard-scopes-build-adapter-')),transforms=[],ids=[...spec.extraScopes],callSites={};
for(const target of spec.targets){
 const path=resolve(target.path),sourceSnapshot=resolve(target.sourceSnapshot),original=readFileSync(sourceSnapshot,'utf8'),tree=ts.createSourceFile(path,original,ts.ScriptTarget.Latest,true,path.endsWith('.js')?ts.ScriptKind.JS:ts.ScriptKind.TS),patches=[],found=[];
 function visit(node){
  const name=(ts.isFunctionDeclaration(node)||ts.isFunctionExpression(node)||ts.isMethodDeclaration(node))?node.name?.getText(tree):ts.isArrowFunction(node)&&ts.isVariableDeclaration(node.parent)?node.parent.name.getText(tree):undefined;
  if(name&&target.functions.includes(name)){
   assert(node.body&&ts.isBlock(node.body));const id=basename(path)+':'+name;found.push(name);ids.push(id);
   patches.push({at:node.body.getStart(tree)+1,text:`\nconst __n08UpdatePhase=globalThis.__n08ReactPhases?.enter(${JSON.stringify(id)});try{\n`});
   patches.push({at:node.body.end-1,text:'\n}finally{globalThis.__n08ReactPhases?.leave(__n08UpdatePhase);}\n'});
  }
  if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)){
   const receiver=node.expression.expression.getText(tree),method=node.expression.name.text;
   let parent=node.parent;while(parent&&!ts.isMethodDeclaration(parent))parent=parent.parent;
   if(['gl','this.gl'].includes(receiver)&&parent&&target.functions.includes(parent.name.getText(tree))){
    const parameter=node.arguments[0]?.getText(tree).split('.').at(-1);const category=method==='getParameter'?{TRANSFORM_FEEDBACK_BINDING:'feedback-binding',MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS:'feedback-capacity',TRANSFORM_FEEDBACK_ACTIVE:'feedback-active',TRANSFORM_FEEDBACK_BUFFER_BINDING:'feedback-generic-buffer'}[parameter]:Object.entries(spec.categories).find(([,names])=>names.includes(method))?.[0]??'state-write';
    const id=basename(path)+':gl:'+category;assert(spec.extraScopes.includes(id));
    callSites[basename(path)+':'+method]=(callSites[basename(path)+':'+method]??0)+1;
    patches.push({at:node.getStart(tree),text:`(()=>{const __n08Call=globalThis.__n08ReactPhases?.enter(${JSON.stringify(id)});try{return `});
    patches.push({at:node.end,text:';}finally{globalThis.__n08ReactPhases?.leave(__n08Call);}})()'});
   }
  }
  ts.forEachChild(node,visit);
 }
 visit(tree);assert.equal(found.length,target.functions.length,path);assert.deepEqual(new Set(found),new Set(target.functions));let changed=original;
 for(const p of patches.sort((a,b)=>b.at-a.at))changed=changed.slice(0,p.at)+p.text+changed.slice(p.at);
 const file=join(out,basename(path));writeFileSync(file,changed);transforms.push({path,sourceSnapshot,sourceSnapshotSha256:hashFile(sourceSnapshot),sha256:hashFile(path),file,sha256Instrumented:hashFile(file),functions:found});
}
assert.equal(new Set(ids).size,ids.length);assert(Object.keys(callSites).length>=6);
const helper=resolve('scripts/engine-product/react-update-phases.ts');
const observer='\nimport {createReactUpdatePhases as __createReactPhases} from '+JSON.stringify(helper.replaceAll('\\','/'))+';Object.assign(globalThis,{__n08ReactPhases:__createReactPhases('+JSON.stringify(ids)+')});\n';
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const hook=transforms.map(r=>`if(!id.includes('?')&&resolve(file)===${JSON.stringify(r.path)}){const instrumented=${JSON.stringify(r.file)};assert.equal(hashFile(instrumented),${JSON.stringify(r.sha256Instrumented)});bindings[instrumented]=hashFile(instrumented);bindings[${JSON.stringify(r.sourceSnapshot)}]=${JSON.stringify(r.sourceSnapshotSha256)};bindings[${JSON.stringify(contract)}]=hashFile(${JSON.stringify(contract)});edits.push({path:resolve(file),instrumented,functions:${JSON.stringify(r.functions)}});return readFileSync(instrumented,'utf8');}`).join('\n')+'\n';
const anchor="const generated = join(out, 'prepare.mjs');";assert.equal(code.split(anchor).length,2);
code=code.replace(anchor,`replace('  if (resolve(file) === main) {',${JSON.stringify(hook+'  if (resolve(file) === main) {')});\nreplace('return code + append;',${JSON.stringify('return code + append + '+JSON.stringify(observer)+';')});\n`+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),helper,helperSha256:hashFile(helper),transforms,ids,callSites,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
