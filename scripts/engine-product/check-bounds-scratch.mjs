/** Isolated current-source scratch trial; preserves the complete bounds workload. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';

const contract=resolve('docs/development/contracts/N08-BOUNDS-SCRATCH.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const row of spec.sources){
  assert.equal(hashFile(row.path),row.sha256,row.path);
  assert.equal(hashFile(row.snapshot),row.sha256,row.snapshot);
}
const source=resolve('scripts/engine-product/check-bounds-joint-reuse-flat.mjs');
let code=readFileSync(source,'utf8');
function replace(a,b){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}
replace("resolve('docs/development/contracts/N08-BOUNDS-JOINT-REUSE-FLAT.json')",JSON.stringify(contract));
replace("N08/bounds-joint-flat-check-","N08/bounds-scratch-check-");
const start=code.indexOf("edit(bounds,'type Box=");
const end=code.indexOf('const candidatePaths={};',start);
assert(start>0&&end>start);
code=code.slice(0,start)+`
edit(bounds,'type JointBatch={values:Float64Array;valid:Uint8Array};',
 'type JointBatch={values:Float64Array;valid:Uint8Array;scratch:Float64Array;busy:boolean};');
edit(bounds,'valid:new Uint8Array(16)}','valid:new Uint8Array(16),scratch:new Float64Array(256),busy:false}');
edit(bounds,'return(packed:Uint8Array)=>{try{return this.#transformed(packed,rows);}catch(error){rows.valid.fill(0);throw error;}};',
 'return(packed:Uint8Array)=>{const busy=rows.busy;rows.busy=true;try{return this.#transformed(packed,rows,busy?undefined:rows.scratch);}catch(error){rows.valid.fill(0);throw error;}finally{rows.busy=busy;}};');
edit(bounds,'#transformed(packed:Uint8Array,rows?:JointBatch)',
 '#transformed(packed:Uint8Array,rows?:JointBatch,scratch?:Float64Array)');
edit(bounds,'matrices=new Float64Array(256);','matrices=scratch??new Float64Array(256);');
`+code.slice(end);
// Both arms now contain the adopted joint cache. The trial only changes storage.
replace("if(mode==='recorded')check(b.corners<a.corners,'no measured joint reuse');",
        "check(b.corners===a.corners,'scratch cannot change actual corner work');");
replace("return{cases,rejected,fullFrames:20,work,",
`const allocations=[];
  const OriginalFloat64=globalThis.Float64Array;
  for(const a of arms){
    let count=0;
    try{
      globalThis.Float64Array=new Proxy(OriginalFloat64,{construct(target,args){if(args[0]===256)count++;return Reflect.construct(target,args);}});
      const run=a.parts[0].jointBatch();
      for(let n=0;n<32;n++)run(identityBytes);
    }finally{globalThis.Float64Array=OriginalFloat64;}
    allocations.push(count);
  }
  equal(allocations,[32,1],'batch scratch allocations');
  // Re-entry during a native-method wrapper must not overwrite outer matrices.
  const reentrant=[];
  for(const a of arms){
    const run=a.parts[0].jointBatch(),other=new Float32Array(identityBytes.slice().buffer);other[12]=37;
    const method=DataView.prototype.getFloat32;let entered=false,inside=false;
    try{
      DataView.prototype.getFloat32=function(...args){
        const result=method.apply(this,args);
        if(!entered&&!inside&&args[0]===128){entered=true;inside=true;try{run(new Uint8Array(other.buffer));}finally{inside=false;}}
        return result;
      };
      reentrant.push(run(identityBytes).bounds);
    }finally{DataView.prototype.getFloat32=method;}
    check(entered,'reentry reached');
  }
  equal(reentrant[0],reentrant[1],'reentrant matrix storage');
  return{allocations,reentry:true,cases,rejected,fullFrames:20,work,`);
replace("'bounds-joint-flat','EXACT_BATCH_BOUNDS_WITH_COMPLETE_PALETTE_AND128BOUNDS_LOCAL'",
        "'bounds-scratch','CURRENT_COMPLETE_PALETTE_AND128BOUNDS_SCRATCH_TRIAL'");
replace("timing[0].reduction>=.10?",
        "timing[0].reduction>=.10&&timing[1].reduction>=-.05?");
replace("const verify=await w.webContents.executeJavaScript('window.verify()'),timing=await",
        "const verify=await w.webContents.executeJavaScript('(()=>{try{return window.verify()}catch(e){return {error:String(e.stack)}}})()');if(verify.error)throw Error(verify.error);const timing=await");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,
  (_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/bounds-scratch-adapter-'));
const generated=join(out,'check.mjs');
writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({
  source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),
  adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),
  generated,generatedSha256:hashFile(generated)
},null,2));
await import(pathToFileURL(generated).href);
