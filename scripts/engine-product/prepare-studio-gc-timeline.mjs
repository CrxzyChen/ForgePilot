/** Extend the source-bound phase adapter with bounded Node GC intervals. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-worker-timeline.mjs');
const contract=resolve('docs/development/contracts/N08-SCHEDULE-GC-TIMELINE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/gc-timeline-adapter-'));
let code=readFileSync(source,'utf8');
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);}
const workerInstall=`const n08GcObserver=new N08PerformanceObserver(list=>{for(const entry of list.getEntries())${'(globalThis as unknown as {__n08WorkerTrace:(kind:string,start:number,end:number,tick:number)=>void}).__n08WorkerTrace'}('worker-gc',entry.startTime,entry.startTime+entry.duration,(entry as PerformanceEntry & {detail?:{kind:number}}).detail?.kind??0);});n08GcObserver.observe({entryTypes:['gc']});`;
replace('const kinds=',`const worker=edits.find(item=>item.file==='studio/workspace/runtime-session-worker.ts');assert(worker);
worker.edits.push(["import { parentPort, workerData } from 'node:worker_threads';","import { parentPort, workerData } from 'node:worker_threads';\\nimport { PerformanceObserver as N08PerformanceObserver } from 'node:perf_hooks';"]);
const initEdit=worker.edits.find(([before])=>before==='let commitCutId = 0;');assert(initEdit);initEdit[1]+=${JSON.stringify(workerInstall)};
const kinds=`);
replace("'main-reply-accept':17}","'main-reply-accept':17,'main-gc':18,'worker-gc':19}");
const mainInstall="const {PerformanceObserver:N08MainPerformanceObserver}=await import('node:perf_hooks');const n08RecordGc=entries=>{for(const e of entries)globalThis.__n08ScheduleTrace(18,e.startTime,e.startTime+e.duration,e.detail?.kind??0);};const n08MainGc=new N08MainPerformanceObserver(list=>n08RecordGc(list.getEntries()));n08MainGc.observe({entryTypes:['gc']});";
replace('const generated=join(out,',`const gcMarker='const extra=\u0060';assert.equal(code.split(gcMarker).length,2);code=code.replace(gcMarker,'init+='+JSON.stringify(${JSON.stringify(mainInstall)})+';\\n'+gcMarker);
const gcDump='finalCount++;clearInterval(n08Pulse);';assert.equal(code.split(gcDump).length,2);code=code.replace(gcDump,'finalCount++;n08RecordGc(n08MainGc.takeRecords());n08MainGc.disconnect();clearInterval(n08Pulse);');
const generated=join(out,`);
replace('[workerSource,contract,import.meta.filename]', '[workerSource,contract,import.meta.filename,'+[source,contract,import.meta.filename].map(p=>JSON.stringify(p.replaceAll('\\','/'))).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
