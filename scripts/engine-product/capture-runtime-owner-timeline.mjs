import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-RUNTIME-OWNER-TIMELINE-COLLECTOR.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.evidence))assert.equal(hashFile(p),h,p);
const methodPath=resolve(process.argv[3]),diagnostic=JSON.parse(readFileSync(methodPath,'utf8'));
assert.equal(hashFile(methodPath),spec.evidence[methodPath]);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/runtime-owner-timeline-capture-'));
function derive(name,source,edit){
 let code=readFileSync(source,'utf8');const edits=[];
 const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push([a,b]);};
 edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);
 writeFileSync(join(out,name+'.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
 return generated;
}
const collector=derive('collector',resolve('scripts/engine-product/capture-input-diagnostics-off.mjs'),replace=>{
 replace('assert.equal(method.edits.length,3);',`assert(method.runtimeOwnerTimeline);
const expected=${JSON.stringify(diagnostic.patches)},seen=new Set();
for(const e of method.edits.filter(r=>r.ownerTimeline)){
 const name=e.path.replaceAll('\\\\','/').split('/').at(-1);
 assert(expected[name]?.some(([a,b])=>a===e.before&&b===e.after),'UNEXPECTED_TIMELINE_PATCH');
 seen.add(JSON.stringify([name,e.before,e.after]));
}
assert.equal(seen.size,Object.values(expected).reduce((n,rows)=>n+rows.length,0));
const ordinaryEdits=method.edits.filter(r=>!r.ownerTimeline);
assert.equal(ordinaryEdits.length,3);`);
 replace('assert.deepEqual(method.edits.map(', 'assert.deepEqual(ordinaryEdits.map(');
});
const promoted=derive('promoted',resolve('scripts/engine-product/capture-block128-promoted.mjs'),replace=>{
 replace("resolve('scripts/engine-product/capture-input-diagnostics-off.mjs')",JSON.stringify(collector));
 replace("'block128-production','ORDINARY120_PRODUCTION_BLOCK128_FULL_UPPER_BOUND'",
  "'runtime-owner-timeline','DIAGNOSTIC120_OWNER_TIMELINE_NOT_QUALIFICATION'");
});
writeFileSync(join(out,'method.json'),JSON.stringify({contract,sha256:hashFile(contract),methodPath,methodSha256:hashFile(methodPath)},null,2));
await import(pathToFileURL(promoted).href);
