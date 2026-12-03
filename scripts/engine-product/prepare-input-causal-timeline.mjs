/** Existing event hooks only, with whole-frame ticks and fence role recorded. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-early-candidate-timeline.mjs'),contract=resolve('docs/development/contracts/N08-INPUT-CAUSAL-TIMELINE.json');
for(const row of JSON.parse(readFileSync(contract,'utf8')).sources)assert.equal(hashFile(row.path),row.sha256);
let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace("docs/development/contracts/N08-EARLY-CANDIDATE-TIMELINE.json","docs/development/contracts/N08-INPUT-CAUSAL-TIMELINE.json");
replace('event(1,this.traceId,0,0);','event(1,this.traceId,this.timeoutPolicy==="pending"?1:0,0);');
const before='  ["  const owner=input.presentationOwner;",';
const extra=[
 ["if(previous.fence.poll(previous.fence.identity).status==='pending')return false;","if(previous.fence.poll(previous.fence.identity).status==='pending'){(globalThis as any).__n08FenceTrace?.event(15,0,previous.input.snapshot.tick,input.snapshot.tick);return false;}"],
 ["    return step.value==='draw-ready'?'ready':'pending';","    if(step.value==='draw-ready')(globalThis as any).__n08FenceTrace?.event(13,0,pending.input.snapshot.tick,0);return step.value==='draw-ready'?'ready':'pending';"],
 ["    return{status:'ready',snapshot:pending.input.snapshot,regions:step.value};","    (globalThis as any).__n08FenceTrace?.event(14,0,pending.input.snapshot.tick,0);return{status:'ready',snapshot:pending.input.snapshot,regions:step.value};"]
];
// These strings live inside the parent builder's hook template literal.
replace(before,extra.map(row=>'  '+JSON.stringify(row).replaceAll('\\n','\\\\n')+',').join('\n')+'\n'+before);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/input-causal-build-adapter-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
