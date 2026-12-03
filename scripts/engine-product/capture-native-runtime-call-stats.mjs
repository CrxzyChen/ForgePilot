/** Installed V8 native counters, no CPU profiler startup in the trace. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,dirname,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-native-message-tasks.mjs');
let code=readFileSync(source,'utf8');const edits=[];
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});}
replace('N08-NATIVE-MESSAGE-TASKS.json','N08-NATIVE-RUNTIME-CALL-STATS.json');
replace("'blink','disabled-by-default-devtools.timeline.invalidationTracking'];","'blink','disabled-by-default-devtools.timeline.invalidationTracking','v8','disabled-by-default-v8.runtime_stats'];");
const changes=[
  ['const names=[]; let inputs=0,active=true;','const names=[],deferred=[]; let inputs=0,active=true;'],
  ['names.push(name);performance.mark(name,{startTime,detail});','names.push(name);deferred.push({name,startTime,detail});'],
  ['const result={version:',"for(const row of deferred)performance.mark(row.name,{startTime:row.startTime,detail:row.detail});deferred.length=0;const result={version:"],
];
replace("const helper=join(out,'observer.mjs');",changes.map(([a,b])=>'helperReplace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+"\nconst helper=join(out,'observer.mjs');");
replace("'native-message-tasks','FIRST8_MESSAGE_DATA_GC_BROWSER_TASKS_FULL120_INPUT_NOT_QUALIFICATION'","'native-runtime-call-stats','FIRST8_V8_NATIVE_COUNTERS_FULL120_DIAGNOSTIC'");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/native-runtime-call-stats-adapter-')),generated=join(out,'capture.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
