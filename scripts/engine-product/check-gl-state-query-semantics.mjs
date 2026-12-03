import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {transformSync} from 'esbuild';
import {instrumentGlNativeCalls} from './instrument-gl-state-queries.mjs';
import {createGlNativeThreadMarks} from './gl-state-query-marks.mjs';
const contract=JSON.parse(readFileSync('docs/development/contracts/N08-GL-STATE-QUERIES.json','utf8'));
const methods=contract.methods.filter(name=>name!=='activity'),marks=[],cleared=[];
const trace=createGlNativeThreadMarks({mark:(name,data)=>marks.push({name,...data}),clearMarks:name=>cleared.push(name)},()=>7);
assert.equal(globalThis.__n08GlNative,undefined);globalThis.__n08GlNative=trace;trace.begin();
let next=0;const checks=[];
try{
 for(const method of methods){
  const text=`export function run(gl,arg){return gl.${method}(arg);}`;
  const changed=instrumentGlNativeCalls('studio-gl-validation-ledger.ts',text);assert.equal(changed.edits.length,1);
  const api=await import('data:text/javascript;base64,'+Buffer.from(transformSync(changed.code,{loader:'ts',format:'esm'}).code).toString('base64'));
  const arg={id:++next},result={id:next},error=Error(method);let calls=0,fail=false;
  const gl={[method](value){assert.equal(this,gl);assert.equal(value,arg);calls++;if(fail)throw error;return result;}};
  assert.equal(api.run(gl,arg),result);assert.equal(calls,1);fail=true;
  assert.throws(()=>api.run(gl,arg),e=>e===error);assert.equal(calls,2);
  checks.push(method);
 }
 const receipt=trace.end();assert.equal(receipt.calls,methods.length*2);assert.equal(receipt.overflow,0);
 assert.equal(marks.length,methods.length*4);assert.equal(cleared.length,marks.length);
 assert(marks.every(r=>r.detail.instance===7));
 const targets=contract.targets.map(file=>{const result=instrumentGlNativeCalls(file,readFileSync('studio/electron/renderer/'+file,'utf8'));assert(result.edits.length);return{file,calls:result.edits.length,methods:[...new Set(result.edits.map(e=>e.method))]};});
 console.log(JSON.stringify({status:'PASS',checks,receipt,targets}));
}finally{delete globalThis.__n08GlNative;}
