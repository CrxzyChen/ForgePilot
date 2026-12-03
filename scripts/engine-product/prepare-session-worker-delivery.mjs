/** Instrument only an isolated build of the current ordinary path. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-SESSION-WORKER-DELIVERY-WAIT.json'),spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const observer=resolve('scripts/engine-product/session-worker-delivery-observer.mjs');
const o='(globalThis as any).__n08HostWait';
const patches={
 'runtime-session-worker.ts':[
  ["  port.postMessage(message, buffer ? [buffer] : []);", "  port.postMessage({...message,n08WorkerClock:{pid:process.pid,timeOrigin:performance.timeOrigin,posted:performance.now()}}, buffer ? [buffer] : []);"],
 ],
 'native-session-schedule.ts':[
  ['  #active = false;',`  #active = false;\n  #n08Owner=${o}?.newOwner()??0;\n  #n08Permit=0;`],
  ['        if (!await this.advance()) {',`        const n08Permit=++this.#n08Permit;let n08Executed=false;
        ${o}?.begin(this.#n08Owner,lifetime+1,n08Permit);
        try { n08Executed=await this.advance(); }
        finally { ${o}?.end(this.#n08Owner,lifetime+1,n08Permit,n08Executed); }
        if (!n08Executed) {`],
 ],
 'runtime-control-service.ts':[
  ['    const first = session.tick;\n    this.#endTick = first + count;',`    const first = session.tick;${o}?.mark(10,first);\n    this.#endTick = first + count;`],
  ['    this.#busy = pending;\n    let accounted = false;',`    this.#busy = pending;${o}?.mark(11);\n    let accounted = false;`],
  ['      const result = await pending;',`      ${o}?.mark(12);const result = await pending;${o}?.mark(13);`],
  ['      this.#publishUiState(session, generation);\n      this.#duration =',`      this.#publishUiState(session, generation);${o}?.mark(14);\n      this.#duration =`],
  ["      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));",`      this.#emit(scheduled && this.#status === 'running' && !sequences.some(ids => ids.length > 0));${o}?.mark(15);`],
  ['      if (this.#busy === pending) this.#busy = undefined;',`      ${o}?.mark(16);if (this.#busy === pending) this.#busy = undefined;`],
 ],
 'native-session-host.ts':[
  ['            const value = decodeNativeHostReply(pending.op, message);',`            if(pending.op==='advanceSummary'||pending.op==='advancePersistent'){${o}?.mark(20);${o}?.delivery(message.tick,message.n08WorkerClock);}
            const value = decodeNativeHostReply(pending.op, message);`],
  ['            pending.resolve(value);',`            if(pending.op==='advanceSummary'||pending.op==='advancePersistent')${o}?.mark(21);
            pending.resolve(value);`],
 ],
};
for(const[name,edits]of Object.entries(patches)) {
 const path=Object.keys(spec.sourceHashes).find(p=>p.endsWith(name));assert(path);
 const text=readFileSync(path,'utf8').replaceAll('\r\n','\n');
 for(const[a]of edits)assert.equal(text.split(a).length,2,name+':'+a);
}
const source=resolve('scripts/engine-product/prepare-studio-engine-profile.mjs');let code=readFileSync(source,'utf8');
const hook=`const diagnostic=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];
 if(diagnostic){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of diagnostic){
 assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after,sessionWait:true});code=code.replace(before,()=>after);}return code;}
`;
const install=`import {SessionWorkerDeliveryObserver} from ${JSON.stringify(pathToFileURL(observer).href)};
globalThis.__n08HostWait=new SessionWorkerDeliveryObserver();
let n08Finishing=false,n08Finished=false;
app.on('before-quit',e=>{if(n08Finished)return;e.preventDefault();if(n08Finishing)return;n08Finishing=true;
 globalThis.__n08HostWait.finish().then(value=>writeFileSync(out+'/session-main-wait.json',JSON.stringify(value)))
 .catch(e=>writeFileSync(out+'/session-main-wait-error.json',JSON.stringify({error:String(e)})))
 .finally(()=>{n08Finished=true;app.quit();});});
`;
const extra=[
 ["  if (resolve(file) === main) {",hook+"  if (resolve(file) === main) {"],
 ["const out=process.env.N08_WINDOW_OUTPUT;let finalCount=0;","const out=process.env.N08_WINDOW_OUTPUT;let finalCount=0;\n"+install],
 ["const edits = [];","const edits = [];"+[import.meta.filename,observer,resolve('scripts/engine-product/host-wait-observer.mjs'),contract].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('')],
 ["fullOrdinaryBuild: true,","fullOrdinaryBuild: true, sessionMainWait:true,"],
].map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n');
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);code=code.replace(anchor,()=>extra+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve(dirname(source),f)).href));
const out=mkdtempSync(resolve('artifacts/engine-product/N08/session-worker-delivery-build-adapter-')),generated=join(out,'prepare.mjs');
writeFileSync(generated,code);writeFileSync(join(out,'method.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,observer,patches,install,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
