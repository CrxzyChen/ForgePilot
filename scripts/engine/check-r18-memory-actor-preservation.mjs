import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';

const contract=readJson('docs/testing/R18-MEMORY-v3-CONTINUOUS.json');
function assertions(path){
 const file=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),found=[];
 const visit=node=>{if(ts.isCallExpression(node)&&/^assert(?:\.|$)/.test(node.expression.getText(file)))found.push(node.getText(file));ts.forEachChild(node,visit);};
 visit(file);return found;
}
const cases=[];
for(const host of ['workbench','player']){
 const path=`scripts/engine/check-r18-${host}-long-run.mjs`,old=contract.baseline[path];
 assert.equal(hashFile(old.path),old.sha256);
 const before=assertions(old.path),after=assertions(path);
 assert.deepEqual(after,before,'Original assertion identities/order/text changed');
 const code=readFileSync(path,'utf8');assert(code.includes("process.argv.includes('--memory-v3')"));
 assert(code.includes('memory.retire()'));assert(code.includes('memory.end(row.events,row.elapsedMs)'));
 cases.push({id:host+'-all-original-assertions-preserved',status:'PASS',assertions:before.length,
   old,current:{path:resolve(path),sha256:hashFile(path)}});
}
const out=mkdtempSync(resolve('artifacts/engine-functional/memory-v3-adoption/r18-actor-check-'));
writeFileSync(join(out,'result.json'),JSON.stringify({identity:'r18-memory-actor-preservation/1',status:'PASS',cases,failures:[],skips:[],
 qualification:'NOT_RUN',formalAdmission:false},null,2));
console.log(JSON.stringify({result:join(out,'result.json'),cases}));
