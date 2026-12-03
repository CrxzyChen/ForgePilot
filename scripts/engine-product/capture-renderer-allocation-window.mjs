/** Bound allocation sampling to first20inputs; keep all120 input assertions. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-renderer-allocation-stacks.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-RENDERER-ALLOCATION-STACKS.json','N08-RENDERER-ALLOCATION-WINDOW.json');
replace("'renderer-allocation-stacks','FULL120_CUMULATIVE_RENDERER_ALLOCATION_DIAGNOSTIC'","'renderer-allocation-window','FIRST20_ALLOCATION_SAMPLE_WITH_FULL120_INPUT_DIAGNOSTIC'");
replace('forcedGc:false});','forcedGc:false,sampledInputs:20});');
replace('    if(state.inputMode===\'continuous\')await command(\'runtime.pause\');`;','    state.allocationSampleStopped=true;`;');
replace('["    if(state.inputMode===\'continuous\')await command(\'runtime.pause\');",stop],',
 '["assert.equal(row.after.resourceError,null);saveState();","assert.equal(row.after.resourceError,null);saveState();if(index===19){"+stop+"}"],');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/renderer-allocation-window-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
