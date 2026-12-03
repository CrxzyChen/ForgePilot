/** Bounded observation in the real ordinary entry; no performance candidate. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-COMMIT-GAP-TAIL.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const observer=resolve('scripts/engine-product/host-wait-observer.mjs');
const o='(globalThis as any).__n08HostWait';
const patches={
 'native-host-scheduler.ts':[
  ['  #sequence = 0;',`  #sequence = 0;\n  #n08Owner=${o}?.newOwner()??0;`],
  ['    child.running = true;',`    child.running = true;${o}?.begin(this.#n08Owner,epoch,permit);`],
  ['      child.running = false;',`      ${o}?.end(this.#n08Owner,epoch,permit,executed);child.running = false;`],
  ["        await this.#send({ op: 'complete', epoch, permit, executed });",
   `        ${o}?.event(3,this.#n08Owner,epoch,permit);await this.#send({ op: 'complete', epoch, permit, executed });${o}?.event(7,this.#n08Owner,epoch,permit);`],
  ['  #send(action: Action): Promise<void> {',`  #send(action: Action): Promise<void> {\n    if(action.op==='complete')${o}?.event(4,this.#n08Owner,action.epoch,action.permit);`],
  ['              child.process.stdin.write(',`              if(action.op==='complete')${o}?.event(5,this.#n08Owner,action.epoch,action.permit,id);\n              child.process.stdin.write(`],
  ["          } else if (value.status === 'ack') {",`          } else if (value.status === 'ack') {\n            ${o}?.event(6,this.#n08Owner,0,0,value.id as number);`],
  ['            this.#overloadDebt = value.debtNs as number;',`            this.#overloadDebt = value.debtNs as number;${o}?.event(9,this.#n08Owner,0,0,value.debtNs as number);`],
 ],
 'runtime-control-service.ts':[
  ['    const first = session.tick;\n    this.#endTick = first + count;',
   `    const first = session.tick;${o}?.mark(10,first);\n    this.#endTick = first + count;`],
  ['    this.#busy = pending;\n    let accounted = false;',`    this.#busy = pending;${o}?.mark(11);\n    let accounted = false;`],
  ['      const result = await pending;',`      ${o}?.mark(12);const result = await pending;${o}?.mark(13);`],
  ['      this.#publishUiState(session, generation);\n      this.#duration =',`      this.#publishUiState(session, generation);${o}?.mark(14);\n      this.#duration =`],
  ["      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));",
   `      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));${o}?.mark(15);`],
  ['      if (this.#busy === pending) this.#busy = undefined;',`      ${o}?.mark(16);if (this.#busy === pending) this.#busy = undefined;`],
 ],
};
for(const[name,edits]of Object.entries(patches)){
 const path=Object.keys(spec.sourceHashes).find(p=>p.endsWith(name));assert(path);
 const text=readFileSync(path,'utf8').replaceAll('\r\n','\n');
 for(const[a]of edits)assert.equal(text.split(a).length,2,name+':'+a);
}
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const hook=`const diagnostic=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];
 if(diagnostic){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of diagnostic){
 assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after,hostWait:true});code=code.replace(before,()=>after);}return code;}
`;
const install=`import {HostWaitObserver} from ${JSON.stringify(pathToFileURL(observer).href)};
globalThis.__n08HostWait=new HostWaitObserver();
app.on('will-quit',()=>{writeFileSync(out+'/host-wait-phases.json',JSON.stringify(globalThis.__n08HostWait.seal()));});
`;
const extra=[
 ["  if (resolve(file) === main) {",hook+"  if (resolve(file) === main) {"],
 ["const out=process.env.N08_WINDOW_OUTPUT;let finalCount=0;","const out=process.env.N08_WINDOW_OUTPUT;let finalCount=0;\n"+install],
 ["const edits = [];","const edits = [];"+[import.meta.filename,observer,contract].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('')],
 ["fullOrdinaryBuild: true,","fullOrdinaryBuild: true, hostWaitPhases:true,"],
].map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n');
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);code=code.replace(anchor,()=>extra+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/commit-gap-tail-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,observer,patches,install,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
