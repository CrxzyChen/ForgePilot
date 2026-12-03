import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-pose-lead-profile.mjs');let code=readFileSync(source,'utf8');
const changes=[];const patch=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);changes.push([a,b]);};
patch("'N08-POSE-LEAD.json'","'N08-POSE-LEAD-TASK.json'");
const pairs=[
 ["if(previous.scope!==scope||!samePresentationSources(previous.input,input))return'idle';","if(previous.scope!==scope||!samePresentationSources(previous.input,input))return'idle';(globalThis as any).__n08LeadOrigin='preparation';"],
 [')startPreparedControllerModels(gl);',"){(globalThis as any).__n08LeadOrigin='raf';startPreparedControllerModels(gl);}"],
];
const hook="\n if(resolve(file)===resolve('studio/electron/renderer/webgl3d-renderer.ts')&&${JSON.stringify(arm)}==='B'){for(const[a,b]of "+JSON.stringify(pairs)+"){assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);}}\n";
patch('const observe=`','const observe=`'+hook.replaceAll('${','\\${'));
patch('add({event,...row});',"add({event,...row,origin:event==='start'?(globalThis as any).__n08LeadOrigin:undefined});");
patch('N08/pose-lead-profile-adapter-','N08/pose-lead-task-profile-adapter-');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/pose-lead-task-profile-wrapper-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),changes,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
