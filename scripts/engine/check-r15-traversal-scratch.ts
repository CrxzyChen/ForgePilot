import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {hashFile,runEngineGate} from './evidence.ts';
import contract from '../../docs/design/R15-TRAVERSAL-SCRATCH-REUSE-CONTRACT.json' with {type:'json'};
assert.equal(hashFile(contract.baseline),contract.baselineSha256);
mkdirSync('artifacts/engine-functional/r15-traversal-scratch',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-traversal-scratch/run-')),files:string[]=[];
async function oracle(path:string,name:string,current:boolean){
 let text=readFileSync(path,'utf8');
 const allocation=current?'new Array<unknown>(length)':'children:unknown[]=[]';
 assert.equal(text.split(allocation).length,2);
 text=text.replace(allocation,current?'allocateScratch(length)':'children:unknown[]=allocateScratch(0)');
 if(current){
  const marker='  copy<T>(value:T):T {';assert.equal(text.split(marker).length,2);
  text=text.replace(marker,`  inspectScratch(){return {depth:this.#depth,slots:this.#scratchSlots,buffers:this.#scratch.length,
    retainedReferences:this.#scratch.reduce((n,row)=>n+row.filter(value=>value!==undefined).length,0),
    capacitySum:this.#scratch.reduce((n,row)=>n+row.length,0)};}\n`+marker);
 }
 text+=`\nlet allocations=0;function allocateScratch(length:number){allocations++;return new Array<unknown>(length);}
 export function readAllocations(){return allocations;}export {ImmutableRenderTransport};\n`;
 const file=join(out,name+'.mjs');
 await build({stdin:{contents:text,loader:'ts',sourcefile:contract.source,resolveDir:resolve(dirname(contract.source))},
  bundle:true,platform:'node',format:'esm',packages:'external',outfile:file,logLevel:'silent'});
 files.push(file);return import(pathToFileURL(file).href);
}
const original=await oracle(contract.baseline,'original',false),current=await oracle(contract.source,'current',true);
type Copy=(value:unknown)=>unknown;
function clearState(transport:{inspectScratch:()=>{depth:number;slots:number;buffers:number;retainedReferences:number;capacitySum:number}}){
 const state=transport.inspectScratch();assert.equal(state.depth,0);assert.equal(state.retainedReferences,0);
 assert.equal(state.capacitySum,state.slots);assert(state.slots<=contract.capacity.maximumRetainedSlots);
 assert(state.buffers<=contract.capacity.maximumDepthSlots);return state;
}
function nested(depth:number,width:number):Record<string,unknown>{
 let value:Record<string,unknown>={leaf:3};
 for(let i=0;i<depth;i++)value={...Object.fromEntries(Array.from({length:width},(_,j)=>['key:'+j,{value:j+i}])),child:value};
 return value;
}
await runEngineGate('R15','r15-render-animation/1','traversal-scratch','CONSTRUCTION_NOT_DEFAULT_RSS_QUALIFICATION',[
 {id:'exact-recursive-reentrant-exception-shape-and-capacity-overflow-behavior-with-cleared-scratch',run(){
  const a=new original.ImmutableRenderTransport(),b=new current.ImmutableRenderTransport();
  const fixtures:Array<(copy:Copy,trace:string[])=>unknown>=[
   (copy,trace)=>({get first(){trace.push('outer-first');const child=copy({get nested(){trace.push('nested');return{value:4};}});return{child};},get last(){trace.push('outer-last');return 7;}}),
   (copy,trace)=>new Proxy({first:1,last:{x:2}},{ownKeys(target){trace.push('keys');assert.deepEqual(copy({other:{field:9}}),{other:{field:9}});return Reflect.ownKeys(target);}}),
   (copy,trace)=>({first:{retained:'must clear'},get bad(){trace.push('bad');copy({get inner(){throw Error('inner failed');}});return 0;}}),
   ()=>({child:{get bad(){throw Error('recursive failed');}},tail:{retained:'must clear'}}),
   ()=>nested(80,1),()=>nested(7,4095),()=>nested(1,4097),()=>nested(2,64),()=>nested(2,2),
  ];
  const results=[];
  for(const fixture of fixtures){
   const traces:string[][]=[],errors:unknown[]=[],values:unknown[]=[];
   for(const transport of [a,b]){const trace:string[]=[];let value,error;
    try{value=transport.copy(fixture(v=>transport.copy(v),trace));}catch(e){assert(e instanceof Error);error={name:e.name,message:e.message};}
    traces.push(trace);errors.push(error);values.push(value);
   }
   assert.deepEqual(traces[1],traces[0]);assert.deepEqual(errors[1],errors[0]);assert.deepEqual(values[1],values[0]);
   results.push({rejected:Boolean(errors[0]),trace:traces[0],state:clearState(b)});
  }
  const detached=b.copy({row:[1,{value:2},3]});
  for(let i=0;i<20;i++)b.copy(nested(2,i));
  assert.deepEqual(detached,{row:[1,{value:2},3]});clearState(b);
  assert.equal(results.filter(r=>r.rejected).length,2);
  return{fixtures:results,outputNeverAliasesScratch:true,overflowRetainsOriginalAcceptance:true};
 }},
 {id:'fresh-immutable-numeric-trees-reuse-only-capacity-with-exact-values-and-bounded-retention',run(){
  const a=new original.ImmutableRenderTransport(),b=new current.ImmutableRenderTransport();
  const tree=(tick:number)=>Object.freeze(Array.from({length:128},(_,row)=>Object.freeze({id:'object:'+row,
   matrix:Object.freeze(Array.from({length:16},(_,lane)=>tick+row/7+lane/11))})));
  a.copy(tree(0));b.copy(tree(0));const before=original.readAllocations(),after=current.readAllocations();
  for(let tick=1;tick<=600;tick++){
   const first=tree(tick),second=tree(tick);assert.equal(a.copy(first),first);assert.equal(b.copy(second),second);
   assert.deepEqual(first,second);clearState(b);
  }
  const previousAllocations=original.readAllocations()-before,currentAllocations=current.readAllocations()-after;
  assert(previousAllocations>100000);assert.equal(currentAllocations,0);
  return{freshFrames:600,numericArraysPerFrame:128,lanesPerArray:16,previousAllocations,currentAllocations,
   scratch:clearState(b),scope:'Private scratch storage reuse; no validation/key/value cache, no RSS qualification'};
 }}
],['scripts/engine/check-r15-traversal-scratch.ts','docs/design/R15-TRAVERSAL-SCRATCH-REUSE-CONTRACT.json',
 contract.source,contract.baseline],()=>files);
