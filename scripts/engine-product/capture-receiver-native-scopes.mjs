import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/capture-native-message-tasks.mjs');let code=readFileSync(source,'utf8');const edits=[];
const replace=(before,after)=>{assert.equal(code.split(before).length,2,before);code=code.replace(before,after);edits.push({before,after});};
replace('N08-NATIVE-MESSAGE-TASKS.json','N08-RECEIVER-NATIVE-SCOPES.json');
replace("'native-message-tasks','FIRST8_MESSAGE_DATA_GC_BROWSER_TASKS_FULL120_INPUT_NOT_QUALIFICATION'","'receiver-native-scopes','FIRST8_CURRENT_CALL_DECODE_GC_BROWSER_FULL120_NOT_QUALIFICATION'");
const changes=[
 ['const names=[]; let inputs=0,active=true;','const names=[],deferred=[]; let inputs=0,active=true;'],
 ['names.push(name);performance.mark(name,{startTime,detail});','names.push(name);deferred.push({name,startTime,detail});'],
 ['const firstRow=rows.length;','globalThis.__n08ReceiverScopes.begin();const firstRow=rows.length;'],
 ['const result={version:',`const receiverScopes=globalThis.__n08ReceiverScopes.end();if(receiverScopes.overflow||!receiverScopes.retired)throw Error('RECEIVER_SCOPES_INCOMPLETE');for(const [index,row] of receiverScopes.rows.entries()){performance.mark('receiver-call-start:'+index,{startTime:row.begin});performance.mark('receiver-call-end:'+index,{startTime:row.end});}for(const row of deferred)performance.mark(row.name,{startTime:row.startTime,detail:row.detail});deferred.length=0;const result={receiverScopes,version:`],
 ["delete globalThis.__n08ServiceMarks;return result;","for(let index=0;index<receiverScopes.rows.length;index++){performance.clearMarks('receiver-call-start:'+index);performance.clearMarks('receiver-call-end:'+index);}delete globalThis.__n08ServiceMarks;return result;"],
];
replace("const helper=join(out,'observer.mjs');",changes.map(([a,b])=>'helperReplace('+JSON.stringify(a)+','+JSON.stringify(b)+');').join('\n')+"\nconst helper=join(out,'observer.mjs');");
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/receiver-native-scopes-capture-')),generated=join(out,'capture.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),adapter:import.meta.filename,adapterSha256:hashFile(import.meta.filename),edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
