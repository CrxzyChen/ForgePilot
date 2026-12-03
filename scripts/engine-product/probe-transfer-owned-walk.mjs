/** Compare a candidate private-transfer walk before changing ordinary product source. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { transform } from 'esbuild';
import { hashFile } from '../engine/evidence.ts';
const beforePath=resolve(process.argv[2]),before=JSON.parse(readFileSync(beforePath,'utf8'));
assert.equal(hashFile(before.snapshot),before.sha256);assert.equal(hashFile(before.source),before.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/transfer-walk-probe-'));
const original=readFileSync(before.snapshot,'utf8'),search='for (const child of Object.values(value)) consume(child);';
assert.equal(original.split(search).length,2);
const variants={before:original,candidate:original.replace(search,'for (const key in value) if (Object.hasOwn(value, key)) consume(value[key]);')};
const modules={};for(const[name,source]of Object.entries(variants)){
  let code=(await transform(source,{loader:'ts',format:'esm',target:'esnext'})).code;
  code=code.replace(/(from\s*|import\(\s*)(['"])(\.{1,2}\/[^'"]+)\2/g,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(before.source),p)).href));
  const file=join(out,name+'.mjs');writeFileSync(file,code);modules[name]=await import(pathToFileURL(file).href);
}
const raw=JSON.parse(readFileSync(before.fixture,'utf8')),payload=raw.initial.renderSnapshot.payload;
assert(payload.drawables.length>1100);const rows=[];
for(let pass=0;pass<5;pass++)for(const name of pass%2?['candidate','before']:['before','candidate']){
  const own=modules[name].createRuntimeRenderPayloadOwner('message-port-transfer/1'),times=[];
  for(let i=0;i<40;i++){
    const value=structuredClone(payload),start=performance.now(),result=own(value),elapsed=performance.now()-start;
    assert.equal(result,value);assert(Object.isFrozen(result));assert(Object.isFrozen(result.drawables[0].worldMatrix));
    if(i>=10)times.push(elapsed);
    if(i===39)assert.deepEqual(result,payload);
  }
  const sorted=[...times].sort((a,b)=>a-b);rows.push({pass,name,samples:times,p50Ms:sorted[14],p95Ms:sorted[28]});
}
const result={identity:'n08-private-transfer-walk-probe/1',status:'MEASURED_CANDIDATE_NOT_IMPLEMENTED',qualification:'NOT_RUN',fixture:before.fixture,drawables:payload.drawables.length,rows,versions:process.versions,hashes:Object.fromEntries([beforePath,before.snapshot,before.fixture,import.meta.filename,join(out,'before.mjs'),join(out,'candidate.mjs')].map(p=>[p,hashFile(p)])),limitations:'Node synchronous ownership walk only; transferred graph is cloned before each measurement, no forced GC. Alternating repeats do not establish renderer/window improvement or all edge-case semantics.'};
const path=join(out,'result.json');writeFileSync(path,JSON.stringify(result,null,2));console.log(JSON.stringify({path,rows:rows.map(({samples:_samples,...r})=>r)}));
