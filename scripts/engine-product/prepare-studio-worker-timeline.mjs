/** Reuse known exact Worker hooks with the fixed main scheduling ring. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-schedule-timeline.mjs');
const workerSource=resolve('scripts/engine-product/prepare-studio-receive-trace.mjs');
const contract=resolve('docs/development/contracts/N08-SCHEDULE-WORKER-TIMELINE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/worker-timeline-adapter-'));
// This is our source-bound adapter definition, not a project script or external input.
const workerText=readFileSync(workerSource,'utf8'),start=workerText.indexOf('const hook='),end=workerText.indexOf("const marker='const extra=`';",start);
assert(start>0&&end>start);
const hooks=join(out,'worker-hooks.mjs');
writeFileSync(hooks,workerText.slice(start,end)+'\nexport {edits};\n');
const edits=(await import(pathToFileURL(hooks).href)).edits.filter(item=>item.file!=='studio/workspace/studio-command-registry.ts');
const kinds={'worker-pose-inflate':7,'worker-pose-admission':8,'worker-pose-decode':9,'worker-presentation':10,'worker-pose-roundtrip':11,'worker-advance':12,'worker-native-request':13,'worker-projection':14,'worker-pose-completion':15,'main-render-accept':16,'main-reply-accept':17};
let code=readFileSync(source,'utf8');
assert.equal(code.split('const init=').length,2);code=code.replace('const init=','let init=');
const marker='const extra=`';assert.equal(code.split(marker).length,2);
code=code.replace(marker,`for(const item of ${JSON.stringify(edits)}){const existing=transforms.find(x=>x.file===item.file);if(existing)existing.edits.push(...item.edits);else transforms.push(item);}\ninit+=${JSON.stringify(`const n08WorkerKinds=${JSON.stringify(kinds)};globalThis.__n08QueryTrace=(kind,start,end,tick)=>{const code=n08WorkerKinds[kind];if(!code)throw Error('N08_WORKER_KIND');globalThis.__n08ScheduleTrace(code,start,end,tick);};`)};\n`+marker);
const kindsBefore="6:'pulse-gap'}",kindsAfter="6:'pulse-gap',"+Object.entries(kinds).map(([name,id])=>id+':'+JSON.stringify(name)).join(',')+'}';
assert.equal(code.split(kindsBefore).length,2);code=code.replace(kindsBefore,kindsAfter.replaceAll('"',"'"));
const binding='[source,contract,import.meta.filename]';assert.equal(code.split(binding).length,2);
code=code.replace(binding,'[source,contract,import.meta.filename,'+[workerSource,contract,import.meta.filename].map(p=>JSON.stringify(p.replaceAll('\\','/'))).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),workerSource,workerSourceSha256:hashFile(workerSource),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),hooks,hooksSha256:hashFile(hooks),kinds,edits},null,2));
await import(pathToFileURL(generated).href);
