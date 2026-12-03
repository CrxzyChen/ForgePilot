/** Preserve all original scheduler checks and change only the explicit second-delay assertion. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-SECOND-POLL-DELAY.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
assert.equal(hashFile(spec.source.snapshot),spec.source.sha256);
const out=mkdtempSync(resolve('artifacts/engine-product/N08/second-poll-delay-check-'));
const records=[];
for(const name of ['presentation-scheduler','viewport-scheduler-owner','early-candidate-scheduler'])for(const frozen of [true,false]){
 const source=resolve('scripts/engine-product/check-'+name+'.mjs');let code=readFileSync(source,'utf8');const edits=[];
 const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
 replace("'"+name+"',","'second-poll-"+name+(frozen?'-before':'-candidate')+"',");
 if(!frozen){
  if(name==='presentation-scheduler'){replace('assert([0,4].includes(delay))','assert([0,1].includes(delay))');replace('assert.deepEqual(f.delays,[0,4])','assert.deepEqual(f.delays,[0,1])');}
  else replace('.tasks.values().next().value.delay,4)','.tasks.values().next().value.delay,1)');
 }
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>{const original=resolve(dirname(source),f);return p+JSON.stringify(pathToFileURL(frozen&&original===spec.source.path?spec.source.snapshot:original).href);});
 replace('[import.meta.filename,','[import.meta.filename,'+[import.meta.filename,source,contract,spec.source.snapshot].map(p=>JSON.stringify(p)).join(',')+',');
 const generated=join(out,name+(frozen?'-before':'-candidate')+'.mjs');writeFileSync(generated,code);records.push({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)});await import(pathToFileURL(generated).href);
}
writeFileSync(join(out,'derivation.json'),JSON.stringify({contract,contractSha256:hashFile(contract),records},null,2));
