/** Derive the current ordinary input build; add bounded Node-side timestamps only. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-RUNTIME-OWNER-TIMELINE.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const observer=resolve('scripts/engine-product/runtime-owner-timeline.ts');
const patches={
 'runtime-owner-host.ts':[
  ['    const id = ++this.#next;',`    const id = ++this.#next;\n    if(op==='input')ownerTrace('main-send',-1,-1,id);`],
  ["        const row = this.#pending.get(message.id);",`        const v=message.value as {tick?:number;inputSequence?:number;auditId?:string}|undefined;\n        if(v?.inputSequence!==undefined)ownerTrace('main-ack',v.tick,v.inputSequence,message.id,v.auditId);\n        const row = this.#pending.get(message.id);`],
  ["          validateRuntimePublicationOrder(this.#summary, message.value.runtime);",`          ownerTrace('main-receive',message.value.runtime.tick,message.value.runtime.nativeInput?.applied,-1,message.value.runtime.nativeInput?.id);\n          validateRuntimePublicationOrder(this.#summary, message.value.runtime);`],
  ["          this.#summary = next; this.#publish(next);",`          this.#summary = next; this.#publish(next);\n          ownerTrace('main-published',next.tick,next.nativeInput?.applied,-1,next.nativeInput?.id);`],
 ],
 'runtime-owner-worker.ts':[
  ["    try { publish('publication', packRuntimeControllerPublication(encoder.encode(value))); }",`    ownerTrace('owner-encode',value.tick,value.nativeInput?.applied,-1,value.nativeInput?.id);\n    try { publish('publication', packRuntimeControllerPublication(encoder.encode(value))); ownerTrace('owner-posted',value.tick,value.nativeInput?.applied,-1,value.nativeInput?.id); }`],
  ["      case 'input': {\n        const expected",`      case 'input': {\n        ownerTrace('owner-input',-1,-1,id);\n        const expected`],
  ["        value = runtime.queueInput(args[0]); break;",`        const accepted=runtime.queueInput(args[0]);value=accepted;\n        ownerTrace('owner-accepted',accepted.tick,accepted.inputSequence,id,accepted.auditId);break;`],
 ],
 'runtime-control-service.ts':[
  ['    const pending = session.persistenceEnabled',`    ownerTrace('advance-start',first,sequences.flat()[0]??0,-1,audit.id);\n    const pending = session.persistenceEnabled`],
  ['      const result = await pending;',`      const result = await pending;\n      ownerTrace('advance-received',first,sequences.flat()[0]??0,-1,audit.id);`],
 ],
};
for(const[name,edits]of Object.entries(patches)){
 const path=Object.keys(spec.sourceHashes).find(p=>p.endsWith('/'+name)||p.endsWith('\\'+name));assert(path);
 const text=readFileSync(path,'utf8').replaceAll('\r\n','\n');
 for(const[before]of edits)assert.equal(text.split(before).length,2,name+':'+before);
}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/runtime-owner-timeline-build-'));
function derive(name,source,edit){
 let code=readFileSync(source,'utf8');
 const edits=[];const replace=(a,b)=>{assert.equal(code.split(a).length,2,a);code=code.replace(a,()=>b);edits.push([a,b]);};
 edit(replace);
 code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
 const generated=join(out,name+'.mjs');writeFileSync(generated,code);
 writeFileSync(join(out,name+'.json'),JSON.stringify({source,sourceSha256:hashFile(source),edits,generated,generatedSha256:hashFile(generated)},null,2));
 return generated;
}
const importObserver=`import {ownerTrace} from ${JSON.stringify(observer.replaceAll('\\','/'))};\n`;
const hook=`const ownerEdits=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];
 if(ownerEdits){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of ownerEdits){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after,ownerTimeline:true});code=code.replace(before,()=>after);}return ${JSON.stringify(importObserver)}+code;}
`;
const profile=derive('profile',resolve('scripts/engine-product/prepare-studio-engine-profile.mjs'),replace=>{
 const extra=[
  ["  if (resolve(file) === main) {",hook+"  if (resolve(file) === main) {"],
  ["const edits = [];","const edits = [];"+[import.meta.filename,observer,contract].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('')],
  ["fullOrdinaryBuild: true,","fullOrdinaryBuild: true, runtimeOwnerTimeline:true,"],
 ].map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n');
 replace('code = code.replace(/',extra+'\ncode = code.replace(/');
});
const promoted=derive('promoted',resolve('scripts/engine-product/prepare-block128-promoted.mjs'),replace=>{
 replace("resolve('scripts/engine-product/prepare-studio-engine-profile.mjs')",JSON.stringify(profile));
});
writeFileSync(join(out,'method.json'),JSON.stringify({contract,contractSha256:hashFile(contract),observer,observerSha256:hashFile(observer),patches},null,2));
await import(pathToFileURL(promoted).href);
