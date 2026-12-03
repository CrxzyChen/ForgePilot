import assert from 'node:assert/strict';
import ts from 'typescript';
import {readFileSync,writeFileSync} from 'node:fs';
import {hashFile} from './evidence.ts';
const pairs=[
 ['scripts/engine/check-r17-player-diagnostic-commands-v7.mjs','scripts/engine/check-r17-player-diagnostic-commands-v8.mjs'],
 ['scripts/engine/check-r17-player-controller-gpu-workbench.mjs','scripts/engine/check-r17-player-frame-target-workbench.mjs'],
 ['scripts/engine/r17-player-controller-gpu-gui-controls-main.mjs','scripts/engine/r17-player-frame-target-gui-controls-main.mjs'],
];
function assertions(path,normalize){
 let text=readFileSync(path,'utf8');if(normalize)text=text.replaceAll('native-player-diagnostic-session/8','native-player-diagnostic-session/7').replaceAll('native-player-renderer-resources/3','native-player-renderer-resources/2');
 const source=ts.createSourceFile(path,text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS),rows=[];
 function visit(node){if(ts.isCallExpression(node)){const expr=node.expression.getText(source);if(expr==='assert'||expr.startsWith('assert.'))rows.push(node.getText(source).replace(/\s+/gu,' '));}ts.forEachChild(node,visit);}visit(source);return rows;
}
const rows=[];for(const[original,current]of pairs){const before=assertions(original,false),after=assertions(current,true),remaining=[...after];for(const text of before){const i=remaining.indexOf(text);assert(i>=0,`${original}: missing ${text}`);remaining.splice(i,1);}rows.push({original,current,originalAssertions:before.length,currentAssertions:after.length,addedAssertions:remaining.length});}
const hashes=Object.fromEntries([process.argv[1],'node_modules/typescript/package.json',...pairs.flat()].map(p=>[p,hashFile(p)]));
const path='artifacts/engine-functional/r17-player-diagnostic-commands-v8/assertion-preservation.json';writeFileSync(path,JSON.stringify({status:'PASS',scope:'Original assertion call AST text retained after explicit session/data version normalization; does not assert all actor statements or all historical scope are identical.',rows,hashes},null,2)+'\n');console.log(JSON.stringify({path,rows}));
