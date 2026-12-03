import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-react-phase-work.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,b);edits.push({before:a,after:b});}
replace("import {createReactPhaseObserver} from './react-phase-observer.mjs';","import {createReactGetterObserver as createReactPhaseObserver} from './react-getter-observer.mjs';");
replace('N08-REACT-PHASE-WORK.json','N08-REACT-GETTER-WORK.json');
replace("const observer=`",`const getterTransforms=[];
for(const [file,label]of [['viewport-content-source.ts','viewport-content'],['workbench-panel-runtime-source.ts','panel']]){
 const path=resolve('studio/electron/renderer',file),original=readFileSync(path,'utf8'),tree=ts.createSourceFile(path,original,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);let body;
 function visit(node){if(ts.isVariableDeclaration(node)&&node.name.getText(tree)==='getSnapshot'&&node.initializer&&ts.isArrowFunction(node.initializer)){assert(ts.isBlock(node.initializer.body));assert(!body);body=node.initializer.body;}ts.forEachChild(node,visit);}
 visit(tree);assert(body);
 const start='\\nconst __n08GetterLabel='+JSON.stringify(label)+"+((globalThis as any).__n08ReactPhase?.current()==='checkIfSnapshotChanged'?':react':':other');const __n08GetterToken=(globalThis as any).__n08ReactPhase?.enter(__n08GetterLabel);try{\\n";
 const finish='\\n}finally{(globalThis as any).__n08ReactPhase?.leave(__n08GetterLabel,__n08GetterToken);}\\n';
 const modified=original.slice(0,body.getStart(tree)+1)+start+original.slice(body.getStart(tree)+1,body.end-1)+finish+original.slice(body.end-1);
 const target=join(out,file);writeFileSync(target,modified);getterTransforms.push({path,target,sourceHash:hashFile(path),targetHash:hashFile(target)});
}
const phaseNames=[...names,'viewport-content:react','viewport-content:other','panel:react','panel:other'];
const observer=${String.fromCharCode(96)}`);
replace('JSON.stringify(names)})});','JSON.stringify(phaseNames)})});');
replace('const hook=`','let hook=`');
replace('const anchor=',`for(const row of getterTransforms)hook+='if(resolve(file)==='+JSON.stringify(row.path)+'){const target='+JSON.stringify(row.target)+';assert.equal(hashFile(target),'+JSON.stringify(row.targetHash)+');bindings[target]=hashFile(target);edits.push({path:resolve(file),instrumented:target});return readFileSync(target,"utf8");}\\n';
const anchor=`);
replace('functions:names,observer,','functions:names,getterTransforms,observer,');
replace("observerSource:resolve('scripts/engine-product/react-phase-observer.mjs'),observerHash:hashFile('scripts/engine-product/react-phase-observer.mjs')","observerSource:resolve('scripts/engine-product/react-getter-observer.mjs'),observerHash:hashFile('scripts/engine-product/react-getter-observer.mjs')");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/react-getter-build-adapter-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
