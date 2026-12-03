import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-PREPARATION-POLL-CADENCE.json');
const spec=JSON.parse(readFileSync(contract,'utf8')),row=spec.sources[0];assert.equal(hashFile(row.snapshot),row.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/preparation-poll-cadence-check-'));
for(const variant of ['before','three'])for(const name of ['presentation-scheduler','early-candidate-scheduler','viewport-scheduler-owner']){
 const source=resolve('scripts/engine-product/check-'+name+'.mjs');let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 if(variant==='before')replace("'../../studio/electron/renderer/viewport-presentation-scheduler.ts'",JSON.stringify(pathToFileURL(row.snapshot).href));
 else if(name==='presentation-scheduler'){
  replace('coalesces-publications-two-tasks-per-raf-and-never-draws-in-task','coalesces-publications-three-tasks-per-raf-and-never-draws-in-task');
  replace('f.fireTask();f.fireTask();assert.deepEqual(f.counts(),{draws:1,prepares:2});assert.equal(f.tasks.size,0);assert.deepEqual(f.delays,[0,4]);','f.fireTask();f.fireTask();f.fireTask();assert.deepEqual(f.counts(),{draws:1,prepares:3});assert.equal(f.tasks.size,0);assert.deepEqual(f.delays,[0,4,4]);');
  replace('{draws:2,prepares:3}','{draws:2,prepares:4}');replace('maxTasksPerRaf:2','maxTasksPerRaf:3');
 }else if(name==='early-candidate-scheduler'){
  replace('early-start-before-first-raf-coalesces-and-shares-two-task-allowance','early-start-before-first-raf-coalesces-and-shares-three-task-allowance');
  replace('install(601);f.task();for(let n=0;n<600;n++)','install(601);f.task();assert.equal(f.tasks.values().next().value.delay,4);f.task();for(let n=0;n<600;n++)');
  replace("[['prepare',600],['prepare',601],['draw',601]]","[['prepare',600],['prepare',601],['prepare',601],['draw',601]]");
  replace('preparationsBeforeFirstRaf:2','preparationsBeforeFirstRaf:3');
 }else{
  replace('    assert.equal(c.tasks.size,0);assert.equal(c.frames.size,1);assert.equal(c.cancelled(),0);',"    const release602=release;release=owner.install(callbacks(603));release602();assert.equal(c.tasks.values().next().value.delay,4);c.task();assert.deepEqual(preparations,[601,602,603]);\n    assert.equal(c.tasks.size,0);assert.equal(c.frames.size,1);assert.equal(c.cancelled(),0);");
  replace('contentInstalls:602','contentInstalls:603');replace('preparationLimitPreserved:2','preparationLimitPreserved:3');
 }
 replace("'N08','engine-product-development/1','"+name+"'","'N08','engine-product-development/1','poll-cadence-"+variant+'-'+name+"'");
 replace('[import.meta.filename,','[import.meta.filename,'+[source,import.meta.filename,contract,row.snapshot].map(p=>JSON.stringify(p)).join(',')+',');
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
 const generated=join(out,variant+'-'+name+'.mjs');writeFileSync(generated,code);
 writeFileSync(generated+'.derivation.json',JSON.stringify({source,sourceSha256:hashFile(source),contract,variant,edits,generated,generatedSha256:hashFile(generated)},null,2));
 await import(pathToFileURL(generated).href);
}
