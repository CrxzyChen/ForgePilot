/** Actual Worker parity; counting modules are separate from CPU timing modules. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-private-ownership-proof.mjs');let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-PRIVATE-OWNERSHIP-PROOF.json','N08-PRIVATE-CHILD-DISPATCH.json');
replace("'private-ownership-proof','ACTUAL_PRIVATE_GRAPH_SINGLE_PROOF_DIFFERENTIAL_NOT_INPUT_QUALIFICATION'","'private-child-dispatch','ACTUAL_PRIVATE_GRAPH_PRIMITIVE_DISPATCH_PARITY_NOT_INPUT_QUALIFICATION'");
replace("'136actual-worker-ticks-complete-publication-parity-and-one-less-weak-registration-per-frozen-node'","'136actual-worker-ticks-complete-publication-parity-and-primitive-call-count'");
replace('const modules=[],files=[],sources=new Set();','const modules=[],workModules=[],files=[],sources=new Set();');
replace(' modules.push(await import(pathToFileURL(generated).href));files.push(generated);',` modules.push(await import(pathToFileURL(generated).href));files.push(generated);
 const sourceCode=readFileSync(path,'utf8'),marker='const consume = <T>(value: T): T => {';assert.equal(sourceCode.split(marker).length,2);
 const countedPath=join(out,'counted-owner-'+index+'.mjs'),counterSource=sourceCode.replace(marker,marker+' n08ConsumeCalls++;')+'\\nlet n08ConsumeCalls=0;export function resetConsumeCalls(){n08ConsumeCalls=0;}export function consumeCalls(){return n08ConsumeCalls;}export {packRuntimeControllerPublication} from "./native-runtime-controller-transport.ts";';
 await build({stdin:{contents:counterSource,loader:'ts',resolveDir:dirname(frozen.path)},bundle:true,platform:'node',format:'esm',packages:'external',outfile:countedPath,logLevel:'silent'});workModules.push(await import(pathToFileURL(countedPath).href));files.push(countedPath);`);
replace('const actors=modules.map','const actors=workModules.map');
replace('state:undefined,adds:0,freezes:0','state:undefined,adds:0,freezes:0,calls:0');
replace('const result=counted(a.own,a.state.renderSnapshot.payload);','a.api.resetConsumeCalls();const result=counted(a.own,a.state.renderSnapshot.payload);a.calls+=a.api.consumeCalls();');
replace('assert.equal(before.adds,before.freezes*3);','assert.equal(before.adds,before.freezes*2);assert(before.calls>after.calls);');
replace('duplicateRegistrationsRemoved:before.adds-after.adds','beforeConsumeCalls:before.calls,afterConsumeCalls:after.calls,primitiveCallsRemoved:before.calls-after.calls,weakRegistrationDelta:before.adds-after.adds');
replace('assert(rows[0].freezes>0);','assert.deepEqual(rows[0],{adds:0,freezes:0});');
const extra=`
 {id:'private-eager-accessor-capture-and-all-primitive-leaves-stay-identical',run(){
  const results=[];
  for(const api of modules){const own=api.createRuntimeRenderPayloadOwner('message-port-transfer/1'),reads=[],root={},child={};
   Object.defineProperty(child,'inner',{enumerable:true,get(){reads.push('child');Object.freeze(root);return 7;}});
   Object.defineProperty(root,'first',{enumerable:true,get(){reads.push('first');return child;}});
   Object.defineProperty(root,'second',{enumerable:true,get(){reads.push('second');return 9;}});
   assert.equal(own(root),root);assert.deepEqual(reads,['first','second','child']);assert(Object.isFrozen(root)&&Object.isFrozen(child));
   const fn=()=>1,symbol=Symbol('leaf'),leaves=[null,undefined,false,true,0,-0,NaN,Infinity,-Infinity,'', 'leaf',1n,symbol,fn];
   const value={leaves};assert.equal(own(value),value);for(let i=0;i<leaves.length;i++)assert(Object.is(value.leaves[i],leaves[i]));assert(!Object.isFrozen(fn));
   for(const leaf of leaves)assert(Object.is(own(leaf),leaf));results.push({reads,leaves:leaves.length});
  }return{implementations:2,results,eagerOrderPreserved:true};
 }},
`;
replace(" {id:'paired-owner-cpu-diagnostic-excludes-clone-and-does-not-qualify-input'",extra+" {id:'paired-owner-cpu-diagnostic-excludes-clone-and-does-not-qualify-input'");
replace('[import.meta.filename,contract,','[import.meta.filename,'+[source,import.meta.filename].map(JSON.stringify).join(',')+',contract,');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,path)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/private-child-check-')),generated=join(out,'check.mjs');writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
