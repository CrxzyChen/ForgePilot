import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {compileScriptDebug} from './script-debug-compiler.ts';

void test('source probes preserve real loops, nested expressions, function var scope and original coordinates',()=>{
 const source=`export function play(x:number){
 let sum=0;
 for(let i=0;i<3;i++) sum+=(()=>i)();
 if(x){var nested=4;sum+=nested;}else sum--;
 const nestedArrow=()=>()=>sum;
 return nestedArrow()()+nested;
}`;
 const {code,map}=compileScriptDebug('scripts/play.ts',source),seen:number[]=[],scopes:unknown[]=[];
 const emitted={exports:{} as {play:(x:number)=>number}};
 runInNewContext(code,{module:emitted,exports:emitted.exports,require:()=>{},__aigameSourceDebugPoint:(_s:string,id:number,read:()=>Array<[string,()=>unknown]>)=>{seen.push(id);scopes.push(read().map(([name,fn])=>{try{return[name,fn()];}catch{return[name,'TDZ'];}}));}});
 assert.equal(emitted.exports.play(1),11);
 assert.deepEqual([...new Set(map.sites.map(s=>s.id))],map.sites.map(s=>s.id));
 assert(map.sites.every(s=>seen.includes(s.id)||s.line===4));
 assert(map.sites.find(s=>s.line===6)?.variables.includes('nested'));
 assert(scopes.some(scope=>JSON.stringify(scope).includes('TDZ')));
 assert.equal(map.sourceHash.length,64);assert.notEqual(map.sourceHash,map.codeHash);
});

void test('only function bodies are instrumented; directives and reserved binding keep explicit boundary',()=>{
 const {code,map}=compileScriptDebug('scripts/empty.ts','const x=1;export function f(){"use strict";return x;}');
 assert.equal(map.sites.length,1);assert.deepEqual(map.sites[0].variables,[]);
 assert(code.indexOf('"use strict"',code.indexOf('function f'))<code.indexOf('__aigameSourceDebugPoint'));
 assert.throws(()=>compileScriptDebug('scripts/bad.ts','export function f(__aigameSourceDebugPoint:any){}'),/Reserved debugger binding/);
 assert.throws(()=>compileScriptDebug('scripts/bad.ts',`export function f(){${Array.from({length:65},(_,i)=>`let v${i}=0;`).join('')}return 1;}`),/Visible bindings/);
});
