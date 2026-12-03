import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdtempSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const contract=resolve('docs/development/contracts/N08-LATE-INPUT-WAKE-PROFILE.json');
const spec=JSON.parse(readFileSync(contract,'utf8'));
for(const[p,h]of Object.entries(spec.sourceHashes))assert.equal(hashFile(p),h,p);
const observer=resolve('scripts/engine-product/late-input-wake-observer.ts');
const patches={
 'native-session-schedule.ts':[
  ['        const waiting = this.#waitForSampling(deadline);',`        wakeTrace('planned',deadline,samplingEpoch);\n        const waiting = this.#waitForSampling(deadline);`],
  ['          try { this.publishWhileWaiting(); }',`          try { this.publishWhileWaiting(); wakeTrace('idle-published',deadline,samplingEpoch); }`],
  ['        if (!await this.advance()) {',`        wakeTrace('woke',deadline,samplingEpoch);\n        if (!await this.advance()) {`],
 ],
 'runtime-control-service.ts':[
  ['    const pending = session.persistenceEnabled',`    wakeTrace('advance-start',first);\n    const pending = session.persistenceEnabled`],
  ['      const result = await pending;',`      const result = await pending;\n      wakeTrace('advance-received',first);`],
 ],
};
for(const[name,edits]of Object.entries(patches)){
 const path=Object.keys(spec.sourceHashes).find(p=>p.replaceAll('\\','/').endsWith('/'+name));assert(path);
 const text=readFileSync(path,'utf8').replaceAll('\r\n','\n');
 for(const[a]of edits)assert.equal(text.split(a).length,2,a);
}
const out=mkdtempSync(resolve('artifacts/engine-product/N08/late-input-wake-build-'));
let code=readFileSync(resolve('scripts/engine-product/prepare-studio-engine-profile.mjs'),'utf8');
const hook=`const wakeEdits=${JSON.stringify(patches)}[file.split(String.fromCharCode(92)).join('/').split('/').at(-1)];
 if(wakeEdits){code=code.replaceAll('\\r\\n','\\n');for(const[before,after]of wakeEdits){assert.equal(code.split(before).length,2,before);edits.push({path:resolve(file),before,after,wakeTimeline:true});code=code.replace(before,()=>after);}return ${JSON.stringify('import {wakeTrace} from '+JSON.stringify(observer.replaceAll('\\','/'))+';\n')}+code;}
`;
const extra=[
 ["  if (resolve(file) === main) {",hook+"  if (resolve(file) === main) {"],
 ["const edits = [];","const edits = [];"+[import.meta.filename,observer,contract].map(p=>`bindings[${JSON.stringify(p)}]=hashFile(${JSON.stringify(p)});`).join('')],
 ["fullOrdinaryBuild: true,","fullOrdinaryBuild: true, lateInputWakeTimeline:true,"],
].map(([a,b])=>`replace(${JSON.stringify(a)},${JSON.stringify(b)});`).join('\n');
const anchor='code = code.replace(/';assert.equal(code.split(anchor).length,2);code=code.replace(anchor,()=>extra+'\n'+anchor);
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,p,_q,f)=>p+JSON.stringify(pathToFileURL(resolve('scripts/engine-product',f)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'method.json'),JSON.stringify({contract,contractSha256:hashFile(contract),observer,patches,generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
