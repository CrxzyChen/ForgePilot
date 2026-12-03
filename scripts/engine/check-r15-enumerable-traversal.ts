import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,readdirSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {runEngineGate,hashFile} from './evidence.ts';
import {createControllerPerformanceProjectFixture} from './controller-performance-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import contract from '../../docs/design/R15-ENUMERABLE-TRAVERSAL-ALLOCATION-CONTRACT.json' with {type:'json'};
const production='studio/workspace/native-runtime-publication.ts';
assert.equal(hashFile(contract.baselineSource),contract.baselineSha256);
mkdirSync('artifacts/engine-functional/r15-enumerable-traversal',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-enumerable-traversal/run-')),files:string[]=[];
async function module(path:string,name:string,original:boolean){
 let body=readFileSync(path,'utf8');
 const needle=original?'const entries=Object.entries(value);':'const keys=Reflect.ownKeys(value),';
 assert.equal(body.split(needle).length,2);
 body=body.replace(needle,original?'const entries=observedEntries(value);':'const keys=observedKeys(value),');
 body+=`\nconst work={enumerations:0,pairArrays:0};
function observedEntries(value:object){const result=Object.entries(value);work.enumerations++;work.pairArrays+=result.length;return result;}
function observedKeys(value:object){work.enumerations++;return Reflect.ownKeys(value);}
export function readWork(){return {...work};}
export {ImmutableRenderTransport};
export {ownNativeControllerRender} from '../resource-validation/native-controller-render.ts';\n`;
 const file=join(out,name+'.mjs');await build({stdin:{contents:body,loader:'ts',sourcefile:production,
   resolveDir:resolve(dirname(production))},bundle:true,platform:'node',format:'esm',packages:'external',outfile:file,logLevel:'silent'});
 files.push(file);return import(pathToFileURL(file).href);
}
const before=await module(contract.baselineSource,'original',true),after=await module(production,'current',false);
function freeze<T>(value:T):T{if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
function exercise(make:(reads:string[])=>unknown){
 const outputs:unknown[]=[],logs:string[][]=[],errors:unknown[]=[],identities:boolean[]=[];
 for(const library of [before,after]){
  const reads:string[]=[],value=make(reads),copy=new library.ImmutableRenderTransport();let result,error;
  try{result=copy.copy(value);}catch(e){assert(e instanceof Error);error={name:e.name,message:e.message};}
  logs.push([...reads]);errors.push(error);outputs.push(result);identities.push(result===value);
  assert.deepEqual(copy.copy({afterFailure:{value:3}}),{afterFailure:{value:3}});
 }
 assert.deepEqual(logs[1],logs[0]);assert.deepEqual(errors[1],errors[0]);
 assert.equal(identities[1],identities[0]);assert.deepEqual(outputs[1],outputs[0]);
 return{reads:logs[0].length,rejected:Boolean(errors[0])};
}
await runEngineGate('R15','r15-render-animation/1','enumerable-traversal','CONSTRUCTION_NOT_RSS_QUALIFICATION',[
 {id:'exact-original-enumeration-descriptor-mutation-getters-symbols-holes-and-proxy-order',run(){
  const cases=[];
  for(const change of ['delete','hidden','add','replace'] as const)for(const array of [false,true]){
   cases.push(exercise(reads=>{
    // The sparse fixture must retain holes, including its final absent element.
    // eslint-disable-next-line unicorn/no-new-array
    const value=(array?new Array<unknown>(5):{}) as Record<PropertyKey,unknown>;
    Object.defineProperty(value,'first',{enumerable:true,get(){reads.push('first');
      if(change==='delete')delete value.second;
      if(change==='hidden')Object.defineProperty(value,'hidden',{value:7,enumerable:true,configurable:true});
      if(change==='add')value.added={late:true};
      if(change==='replace')Object.defineProperty(value,'second',{value:9,enumerable:true,configurable:true});
      return Object.defineProperty({},'child',{enumerable:true,get(){reads.push('child');return 1;}});
    }});
    Object.defineProperty(value,'second',{enumerable:true,configurable:true,get(){reads.push('second');return 2;}});
    Object.defineProperty(value,'hidden',{enumerable:false,configurable:true,value:4});
    Object.defineProperty(value,Symbol('ignored'),{enumerable:true,get(){throw Error('Symbol must not be read');}});
    if(array)value[3]={last:5};return value;}));
  }
  for(const frozen of [false,true])for(const nullPrototype of [false,true]){
   cases.push(exercise(reads=>{const value:Record<string,unknown>=Object.assign(Object.create(nullPrototype?null:Object.prototype),{one:{x:2},two:3});
    if(frozen)Object.freeze(value);
    return new Proxy(value,{
     ownKeys(target){reads.push('keys');return Reflect.ownKeys(target);},
     getOwnPropertyDescriptor(target,key){reads.push('descriptor:'+String(key));return Reflect.getOwnPropertyDescriptor(target,key);},
     get(target,key,receiver){reads.push('get:'+String(key));return Reflect.get(target,key,receiver);},
     getPrototypeOf(target){reads.push('prototype');return Reflect.getPrototypeOf(target);},
     isExtensible(target){reads.push('extensible');return Reflect.isExtensible(target);}
    });}));
  }
  cases.push(exercise(reads=>{const value={first:1};Object.defineProperty(value,'bad',{enumerable:true,get(){reads.push('bad');throw Error('capture failed');}});return value;}));
  cases.push(exercise(()=>{const value:Record<string,unknown>={};value.cycle=value;return value;}));
  cases.push(exercise(()=>new Date(0)));cases.push(exercise(()=>new Uint8Array(4)));
  assert.equal(cases.length,16);assert.equal(cases.filter(c=>c.rejected).length,4);
  return{cases:cases.length,negativeCases:4,exactGetterDescriptorAndProxyTrace:true,errorsAndCleanupPreserved:true};
 }},
 {id:'fresh-full512_32x4-sdk600-ticks-exact-immutable-values-and-pair-array-work',async run(){
  const fixture=createControllerPerformanceProjectFixture(out);
  const host=await NativeProjectSession.open(fixture.root,resolve('target/release/game-runtime.exe'),{render:true});
  const targets=[1,121,241,301,481,600],records=[];
  const original=new before.ImmutableRenderTransport(),current=new after.ImmutableRenderTransport();
  const oldStart=before.readWork(),newStart=after.readWork();
  try{
   for(let tick=1;tick<=600;tick++){
    assert.equal((await host.advance([[]])).failure,null);if(!targets.includes(tick))continue;
    const snapshot=host.renderSnapshot(1,tick)!;assert.equal(snapshot.payload.drawables.length,672);
    assert.equal(snapshot.payload.controller!.observation.actors.length,32);
    const first=structuredClone(snapshot),second=structuredClone(snapshot);
    const a={...first,payload:{...first.payload,controller:before.ownNativeControllerRender(first.payload.controller)}};
    const b={...second,payload:{...second.payload,controller:after.ownNativeControllerRender(second.payload.controller)}};
    freeze(a);freeze(b);const expected=original.copy(a),actual=current.copy(b);
    assert.equal(expected,a);assert.equal(actual,b);assert.deepEqual(actual,expected);
    const oldWork=before.readWork(),newWork=after.readWork();
    assert.equal(current.copy(actual),actual);assert.equal(original.copy(expected),expected);
    assert.deepEqual(before.readWork(),oldWork);assert.deepEqual(after.readWork(),newWork);
    records.push({tick,drawables:672,actors:32,exact:true});
   }
  }finally{await host.close();}
  const oldEnd=before.readWork(),newEnd=after.readWork();
  const originalEnumerations=oldEnd.enumerations-oldStart.enumerations,currentEnumerations=newEnd.enumerations-newStart.enumerations;
  const originalPairArrays=oldEnd.pairArrays-oldStart.pairArrays,currentPairArrays=newEnd.pairArrays-newStart.pairArrays;
  assert.equal(originalEnumerations,currentEnumerations);assert(originalEnumerations>10000);
  assert(originalPairArrays>100000);assert.equal(currentPairArrays,0);assert.equal(records.length,6);
  files.push(...readdirSync(fixture.root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
  return{actualTicks:600,records,originalEnumerations,currentEnumerations,originalPairArrays,currentPairArrays,
    scope:'Same complete recursive proof and values, no pair arrays; does not establish default32MiB RSS qualification'};
 }}
],['scripts/engine/check-r15-enumerable-traversal.ts',production,contract.baselineSource,
 'docs/design/R15-ENUMERABLE-TRAVERSAL-ALLOCATION-CONTRACT.json',...nativeRuntimeEvidenceSources(),
 'target/release/game-runtime.exe'],()=>files);
