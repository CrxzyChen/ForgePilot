/** Same full app build; bounded held-picture counters are read only at retirement. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-worker-ordinary-profile.mjs'),contract=resolve('docs/development/contracts/N08-WORKER-HELD-BACKBUFFER.json');
let code=readFileSync(source,'utf8');assert.equal(code.split("'before-host-ack/1'").length,2);code=code.replace("'before-host-ack/1'","'draw-before-host-ack/1'");
const edits=[
 ['  const resources=new ViewportWorkerResourceOwner()','  let heldPresentation;const resources=new ViewportWorkerResourceOwner()'],
 ['    try{presenter?.dispose();}','    heldPresentation=presenter?.work;try{presenter?.dispose();}'],
 ["kind:'closed',frames:frameCount","kind:'closed',heldPresentation,frames:frameCount"],
];
const hook=`if(resolve(file)===resolve('studio/electron/renderer/viewport-worker-server.ts')){code=code.replaceAll('\\r\\n','\\n');for(const [before,after]of ${JSON.stringify(edits)}){assert.equal(code.split(before).length,2,before);code=code.replace(before,()=>after);edits.push({path:resolve(file),before,after});}return code;}\n`;
assert.equal(code.split('const overlay=').length,2);code=code.replace('const overlay=','let overlay=');
const before='const bound=[import.meta.filename,contract,manifestPath,manifest.candidate];';assert.equal(code.split(before).length,2);
code=code.replace(before,()=>`overlay=${JSON.stringify(hook)}+overlay;\nconst bound=[import.meta.filename,contract,manifestPath,manifest.candidate,${JSON.stringify(import.meta.filename)},${JSON.stringify(contract)}];`);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-held-profile-build-')),generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sha256:hashFile(source),contract,edits,generated,generatedSha256:hashFile(generated)},null,2));await import(pathToFileURL(generated).href);
