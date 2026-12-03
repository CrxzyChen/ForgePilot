import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
const contractPath='docs/design/R15-CONTROLLER-SEMANTIC-MATCHER-REUSE-CONTRACT.json',contract=JSON.parse(readFileSync(contractPath,'utf8')),source=contract.source;
assert.equal(hashFile(contract.snapshot),contract.sourceSha256);
mkdirSync('artifacts/engine-functional/r15-controller-semantic-matcher-check',{recursive:true});const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-semantic-matcher-check/run-')),files:string[]=[];
async function load(path:string,name:string){const target=join(out,name+'.mjs');await build({stdin:{contents:readFileSync(path,'utf8')+'\nexport {semantic as compareSemantic};\n',loader:'ts',resolveDir:resolve(dirname(source))},bundle:true,platform:'node',format:'esm',packages:'external',outfile:target,logLevel:'silent'});files.push(target);return(await import(pathToFileURL(target).href)).compareSemantic as (value:unknown,prefix:string)=>boolean;}
const previous=await load(contract.snapshot,'original'),current=await load(source,'current');
await runEngineGate('R15','r15-render-animation/1','controller-semantic-matchers','CONSTRUCTION_NOT_DEFAULT_PERFORMANCE_QUALIFICATION',[
 {id:'six-private-prefixes-original-complete-boundary-and-ascii-pair-equivalence-with-zero-recurring-regexp-construction',run(){
  const prefixes=['session','animation-instance','bone','node','socket','morph'];let comparisons=0,oldConstructions=0,newConstructions=0;
  const Original=globalThis.RegExp;
  for(const prefix of prefixes){const values:unknown[]=[undefined,null,0,1,true,{},[],prefix+':',prefix+':a',prefix+':a.b/c-d_e',prefix+':A',prefix+':中文',prefix+':😀',prefix+':a\n',prefix+':a\r',prefix+':a\u2028',prefix+':a\u2029'];
   for(const length of [159,160,161])values.push(prefix+':a'.padEnd(length-prefix.length,'a'));
   for(let a=0;a<128;a++)for(let b=0;b<128;b++)values.push(prefix+':'+String.fromCharCode(a,b));
   for(const value of values){let expected:boolean,actual:boolean;
    try{globalThis.RegExp=class extends Original{constructor(...args:ConstructorParameters<typeof RegExp>){super(...args);oldConstructions++;}} as unknown as typeof RegExp;expected=previous(value,prefix);
     globalThis.RegExp=class extends Original{constructor(...args:ConstructorParameters<typeof RegExp>){super(...args);newConstructions++;}} as unknown as typeof RegExp;actual=current(value,prefix);
    }finally{globalThis.RegExp=Original;}
    assert.equal(actual!,expected!);comparisons++;
   }
  }
  assert(oldConstructions>98000);assert.equal(newConstructions,0);
  return{comparisons,oldConstructions,newConstructions,sourceSnapshot:contract.snapshot,numericAdmission:'Original numeric lanes, detach and errors remain required; separate original wire ownership3cases executed',performanceQualification:'NOT_RUN'};
 }}
],[source,contractPath,contract.snapshot,'scripts/engine/check-r15-controller-semantic-matchers.ts'],()=>files);
