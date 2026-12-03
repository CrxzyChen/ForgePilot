import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
const baselinePath='artifacts/engine-functional/R15/studio-immutable-traversal-before/run-PQhcOb/result.json',baseline=JSON.parse(readFileSync(baselinePath,'utf8')),production='studio/workspace/native-runtime-publication.ts',frozen=join(dirname(baselinePath),baseline.sourceSnapshots[production]);assert.equal(hashFile(frozen),baseline.hashes[production]);
mkdirSync('artifacts/engine-functional/r15-immutable-traversal',{recursive:true});const output=mkdtempSync(resolve('artifacts/engine-functional/r15-immutable-traversal/run-')),files:string[]=[];
async function testModule(source:string,name:string){const path=join(output,name+'.mjs');await build({stdin:{contents:source+'\nexport {ImmutableRenderTransport};',sourcefile:'native-runtime-publication.ts',loader:'ts',resolveDir:resolve(dirname(production))},bundle:true,platform:'node',format:'esm',packages:'external',outfile:path,logLevel:'silent'});files.push(path);return import(pathToFileURL(path).href);}
const before=await testModule(readFileSync(frozen,'utf8'),'original'),after=await testModule(readFileSync(production,'utf8'),'current');
function frozenTree(v:any){if(!v||typeof v!=='object')return;assert(Object.isFrozen(v));for(const c of Object.values(v))frozenTree(c);}
await runEngineGate('R15','r15-render-animation/1','studio-immutable-traversal','CONSTRUCTION',[
 {id:'original-mutable-shallow-frozen-sparse-array-null-prototype-and-output-detachment',run(){let cases=0;
  for(const rootFrozen of [false,true])for(const childFrozen of [false,true])for(const length of [0,1,9]){
   const make=()=>{const array=new Array(length);if(length)array[length-1]={value:-0};(array as any).extra={a:2};const nullRecord=Object.assign(Object.create(null),{array,value:'normal'});const child={nullRecord,number:NaN};if(childFrozen)Object.freeze(child);const root={child,repeat:child};if(rootFrozen)Object.freeze(root);return root;};
   const original=make(),current=make(),a=new before.ImmutableRenderTransport().copy(original),b=new after.ImmutableRenderTransport().copy(current);assert.deepEqual(b,a);frozenTree(b);assert.equal(b.child.nullRecord.array.length,length);assert.equal(Object.getPrototypeOf(b.child.nullRecord),null);assert.deepEqual(Object.keys(b.child.nullRecord.array),Object.keys(a.child.nullRecord.array));
   assert.notEqual(a.child,original.child);assert.notEqual(b.child,current.child);assert.notEqual(b.child,b.repeat);(current.child.nullRecord.array as any).extra.a=4;assert.equal((b.child.nullRecord.array as any).extra.a,2);cases++;
  }
  const immutable=Object.freeze({nested:Object.freeze([Object.freeze({x:1})])}),transport=new after.ImmutableRenderTransport();assert.equal(transport.copy(immutable),immutable);assert.equal(transport.copy(immutable),immutable);
  return{cases,holesAndLengthPreserved:true,mutableCallerNotCachedOrFrozen:true,recursiveFrozenProofStillRequired:true};
 }},
 {id:'original-getter-entry-capture-order-parent-freeze-and-cycle-nonplain-errors',run(){let cases=0;
  for(const frozenRoot of [false,true])for(const freezeDuringChild of [false,true]){
   const make=()=>{const reads:string[]=[],root:any={},child:any={};Object.defineProperty(child,'inner',{enumerable:true,get(){reads.push('child.inner');if(freezeDuringChild)Object.freeze(root);return 7;}});Object.freeze(child);
    Object.defineProperty(root,'first',{enumerable:true,get(){reads.push('root.first');return child;}});Object.defineProperty(root,'second',{enumerable:true,get(){reads.push('root.second');return 11;}});if(frozenRoot)Object.freeze(root);return{root,reads};};
   const a=make(),b=make(),oldResult=new before.ImmutableRenderTransport().copy(a.root),newResult=new after.ImmutableRenderTransport().copy(b.root);assert.deepEqual(b.reads,a.reads);assert.equal(newResult===b.root,oldResult===a.root);assert.deepEqual(newResult,oldResult);cases++;
  }
  for(const make of [()=>new Date(0),()=>new Map(),()=>{const o:any={nested:{}};o.nested.loop=o;return o;}]){
   const oldCopy=new before.ImmutableRenderTransport(),copy=new after.ImmutableRenderTransport();assert.throws(()=>oldCopy.copy(make()));assert.throws(()=>copy.copy(make()));assert.deepEqual(copy.copy({afterFailure:{good:1}}),oldCopy.copy({afterFailure:{good:1}}));cases++;
  }return{cases,sameReadOrderAndFreezeTiming:true,originalCycleAndPrototypeRejection:true,failureClearsVisitingGuard:true};
 }}
],['scripts/engine/check-r15-studio-immutable-traversal.ts',production,'studio/workspace/native-runtime-controller-transport.ts','studio/presentation/native-render-bridge.ts','studio/resource-validation/native-controller-render.ts','docs/design/R15-STUDIO-IMMUTABLE-TRAVERSAL-CONTRACT.json',baselinePath,frozen],()=>files);
