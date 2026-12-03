/** Resolve browser invalidation owners after the measured trace ends. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-receiver-native-scopes.mjs');let code=readFileSync(source,'utf8');
const anchor="replace('N08-NATIVE-MESSAGE-TASKS.json','N08-RECEIVER-NATIVE-SCOPES.json');";assert.equal(code.split(anchor).length,2);
const changes=[
 ["'disabled-by-default-devtools.timeline.invalidationTracking'];","'disabled-by-default-devtools.timeline.invalidationTracking','disabled-by-default-devtools.timeline.stack'];"],
 ['state.gpuServiceTrace=await serviceTrace.stop();for',"state.gpuServiceTrace=await serviceTrace.stop();const dom=await cdp.call('DOMSnapshot.captureSnapshot',{computedStyles:[],includePaintOrder:true});const dp=join(out,'browser-dom-snapshot.json');writeFileSync(dp,JSON.stringify(dom));artifacts.push(dp);for"],
 ];
code=code.replace(anchor,anchor+'\n'+changes.map(([a,b])=>'replace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n'));
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/receiver-layout-owners-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),changes,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
