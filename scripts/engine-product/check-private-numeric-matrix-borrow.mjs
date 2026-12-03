/** Actual mixed drawable matrices compared with the frozen copy path. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, transform } from 'esbuild';
import { StudioFrameMatrixCache } from '../../studio/electron/renderer/studio-frame-matrix-cache.ts';
import { StudioPresentationMatrixCache, isPrivatePresentationMatrix } from '../../studio/electron/renderer/studio-presentation-numeric-cache.ts';
import { createRuntimeRenderPayloadOwner } from '../../studio/workspace/native-runtime-publication.ts';
import { hashFile, runEngineGate } from '../engine/evidence.ts';
const contract='docs/development/contracts/N08-PRIVATE-NUMERIC-MATRIX-BORROW.json';
const spec=JSON.parse(readFileSync(contract,'utf8')),before=JSON.parse(readFileSync(spec.before,'utf8'));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/numeric-borrow-check-')),old={};
const artifacts=[];for(const row of before.sources){assert.equal(hashFile(row.snapshot),row.sha256);if(row.source.endsWith('webgl3d-renderer.ts'))continue;
  let code=(await transform(readFileSync(row.snapshot,'utf8'),{loader:'ts',format:'esm',target:'esnext'})).code;
  code=code.replace(/(from\s*|import\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(row.source),p)).href));
  const path=join(out,row.source.split('/').at(-1)+'.mjs');writeFileSync(path,code);artifacts.push(path);Object.assign(old,await import(pathToFileURL(path).href));
}
const fixture='artifacts/engine-product/N08/studio-engine-profile-prepared-e1L459/capture-JzmXBs/result.json';
const payload=JSON.parse(readFileSync(fixture,'utf8')).initial.renderSnapshot.payload;
const drawables=payload.drawables.filter(d=>d.space==='3d'&&d.worldMatrix?.length===16);assert(drawables.length>=1152);
const own=value=>createRuntimeRenderPayloadOwner('message-port-transfer/1')(value);
const prepare=d=>{assert(d.worldMatrix.length===16&&d.worldMatrix.every(Number.isFinite));return Float32Array.from(d.worldMatrix);};
const deps=await build({entryPoints:[import.meta.filename],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('N08','engine-product-development/1','private-numeric-matrix-borrow','EXACT_MATRIX_OWNERSHIP_WORK_NOT_WINDOW_QUALIFICATION',[
  {id:'actual-mixed-six-frames-eight-consumers-original-values-with-fewer-matrix-copies',run(){
    const results=[];
    for(const[name,Frame,Numeric]of [['before',old.StudioFrameMatrixCache,old.StudioPresentationMatrixCache],['current',StudioFrameMatrixCache,StudioPresentationMatrixCache]]){
      const numeric=new Numeric(prepare),scratch=new Float32Array(16);let slices=0,resolutions=0;const slice=Reflect.get(Float32Array.prototype,'slice');
      Float32Array.prototype.slice=function(...args){slices++;return slice.apply(this,args);};
      try{for(let frameIndex=0;frameIndex<6;frameIndex++){
        const inputs=own(structuredClone(drawables)),frame=new Frame(prepare);numeric.begin();
        const resolve=d=>{resolutions++;return numeric.borrowPrivate?numeric.borrowPrivate(d.id,d,'world',d.worldMatrix,scratch):numeric.getInto(d.id,d,'world',d.worldMatrix,scratch);};
        for(let consumer=0;consumer<8;consumer++)for(const d of inputs)assert.deepEqual(frame.borrowPrivate(d,resolve),prepare(d));
        numeric.finish();assert.equal(numeric.report().entries,drawables.length);assert(frame.report().retainedBytesEstimate<=4*1024*1024);
      }}finally{Float32Array.prototype.slice=slice;}
      assert.equal(resolutions,drawables.length*6);assert.equal(slices,drawables.length*(name==='before'?7:1));results.push({name,drawables:drawables.length,frames:6,consumers:8,slices,resolutions});
    }return{results};
  }},
  {id:'generic-output-scratch-failure-and-private-frame-lifetime-remain-isolated',run(){
    const raw=structuredClone(drawables[0]),privateInput=own(structuredClone(raw)),scratch=new Float32Array(16),numeric=new StudioPresentationMatrixCache(prepare);
    numeric.begin();const borrowed=numeric.borrowPrivate(raw.id,privateInput,'world',privateInput.worldMatrix,scratch);assert(isPrivatePresentationMatrix(borrowed));scratch.fill(91);assert.deepEqual(borrowed,prepare(raw));
    const output=numeric.getInto(raw.id,raw,'world',raw.worldMatrix,scratch);assert.equal(output,scratch);output.fill(92);assert.deepEqual(borrowed,prepare(raw));
    const generic=numeric.borrowPrivate(raw.id,raw,'world',raw.worldMatrix,scratch);assert.equal(generic,scratch);assert(!isPrivatePresentationMatrix(generic));
    raw.worldMatrix[12]+=7;assert.deepEqual(numeric.borrowPrivate(raw.id,raw,'world',raw.worldMatrix,scratch),prepare(raw));assert.deepEqual(borrowed,prepare(privateInput));
    const frame=new StudioFrameMatrixCache(prepare),resolve=()=>borrowed;assert.equal(frame.borrowPrivate(privateInput,resolve),borrowed);
    numeric.finish();numeric.clear();assert.deepEqual(frame.borrowPrivate(privateInput,resolve),prepare(privateInput));
    assert.throws(()=>numeric.borrowPrivate(raw.id,privateInput,'world',privateInput.worldMatrix,new Float32Array(15)),/STUDIO_MATRIX_OUTPUT_SHAPE/);
    const throwing=new StudioPresentationMatrixCache(()=>{throw Error('PREPARE_FAILED');});assert.throws(()=>throwing.borrowPrivate(raw.id,privateInput,'world',privateInput.worldMatrix,scratch),/PREPARE_FAILED/);assert.equal(throwing.report().entries,0);
    const external=new Float32Array(16);assert(!isPrivatePresentationMatrix(external));const copyFrame=new StudioFrameMatrixCache(prepare),resolver=()=>external;
    const copy=copyFrame.borrowPrivate(privateInput,resolver);assert.notEqual(copy,external);external.fill(3);assert.deepEqual(copy,new Float32Array(16));
    return{genericCopied:true,scratchIsolated:true,evictedFrameStillValid:true,failureNotCached:true,unprovenResolverCopied:true};
  }},
  {id:'capacity-fallback-is-not-marked-as-owned-and-frame-copy-preserves-it',run(){
    const numeric=new StudioPresentationMatrixCache(prepare),scratch=new Float32Array(16),inputs=own(Array.from({length:4100},(_,i)=>({...structuredClone(drawables[0]),id:'drawable:capacity-'+i})));numeric.begin();let overflow;
    for(const input of inputs)overflow=numeric.borrowPrivate(input.id,input,'world',input.worldMatrix,scratch);
    assert.equal(numeric.report().entries,4096);assert(numeric.report().retainedBytesEstimate<=4*1024*1024);assert(!isPrivatePresentationMatrix(overflow));
    const frame=new StudioFrameMatrixCache(prepare),last=inputs.at(-1),resolve=()=>overflow;const copy=frame.borrowPrivate(last,resolve);assert.notEqual(copy,overflow);overflow.fill(99);assert.deepEqual(copy,prepare(last));
    return{entries:4096,overflowInputs:4,overflowCopied:true};
  }},
],[...Object.keys(deps.metafile.inputs),contract,spec.before,...before.sources.map(r=>r.snapshot),fixture],()=>artifacts);
