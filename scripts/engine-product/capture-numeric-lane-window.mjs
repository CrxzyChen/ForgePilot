import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/check-studio-engine-profile.mjs'),contract=resolve('docs/development/contracts/N08-NUMERIC-LANE-IDENTITY.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/numeric-lane-collector-'));
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('assert.equal(p.profile.total,4200);',"assert.equal(p.profile.numericLaneWork,'single-post-capture-read');assert.equal(p.profile.total,4200);");
replace("'assert(state.finalPaused.renderSnapshot.payload.drawables.some(row=>row.visible));'", "'assert(state.finalPaused.renderSnapshot.payload.drawables.some(row=>row.visible));state.numericLaneWork=await evaluate(\"window.__n08NumericWork()\");assert(state.numericLaneWork.identityReused>0);assert(state.numericLaneWork.entries<=4096&&state.numericLaneWork.retainedBytesEstimate<=4*1024*1024);'");
replace('pause:state.pause, normalExit: true, observedOwners:', 'numericLaneWork:state.numericLaneWork,pause:state.pause, normalExit: true, observedOwners:');
replace('[process.argv[1],import.meta.filename,','[process.argv[1],import.meta.filename,'+[source,contract,import.meta.filename].map(p=>JSON.stringify(p.replaceAll('\\','/'))).join(',')+',');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
