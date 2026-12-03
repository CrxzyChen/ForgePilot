/** Add read-only DOM ownership after the existing bounded trace has stopped. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-native-message-tasks.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace("'disabled-by-default-devtools.timeline.invalidationTracking'];", "'disabled-by-default-devtools.timeline.invalidationTracking','disabled-by-default-devtools.timeline.stack'];");
replace('state.gpuServiceTrace=await serviceTrace.stop();for', "state.gpuServiceTrace=await serviceTrace.stop();const dom=await cdp.call('DOMSnapshot.captureSnapshot',{computedStyles:[],includePaintOrder:true});const dp=join(out,'browser-dom-snapshot.json');writeFileSync(dp,JSON.stringify(dom));artifacts.push(dp);for");
replace("'native-message-tasks','FIRST8_MESSAGE_DATA_GC_BROWSER_TASKS_FULL120_INPUT_NOT_QUALIFICATION'", "'browser-layout-owners','FIRST8_LAYOUT_STACKS_DOM_OWNERS_FULL120_INPUT_NOT_QUALIFICATION'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/browser-layout-owner-adapter-'));
const generated=join(out,'capture.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
