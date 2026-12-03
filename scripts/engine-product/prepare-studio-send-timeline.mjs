/** Add sender intervals to the existing diagnostic-only Worker/GC adapter. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const source=resolve('scripts/engine-product/prepare-studio-gc-timeline.mjs');
const contract=resolve('docs/development/contracts/N08-WORKER-SEND-TIMELINE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/send-timeline-adapter-'));
let code=readFileSync(source,'utf8');
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);}
const hook="(globalThis as unknown as {__n08WorkerTrace:(kind:string,start:number,end:number,tick:number)=>void}).__n08WorkerTrace";
const edits=[
 ["function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {", "function postReply(message:Record<string,unknown>&{presentation?:NativeHostPresentation}) {const n08ReplyPrepareStarted=performance.now();"],
 ["  port.postMessage(message, buffer ? [buffer] : []);", "  const n08PostStarted=performance.now();port.postMessage(message, buffer ? [buffer] : []);const n08PostEnded=performance.now();"+hook+"('worker-reply-prepare',n08ReplyPrepareStarted,n08PostStarted,Number(message.tick??0));"+hook+"('worker-post-message',n08PostStarted,n08PostEnded,Number(message.tick??0));"],
];
replace('const kinds=`);',`worker.edits.push(...${JSON.stringify(edits).replaceAll('`','\\`')});
const kinds=\u0060);`);
replace("'main-reply-accept':17,'main-gc':18,'worker-gc':19}","'main-reply-accept':17,'main-gc':18,'worker-gc':19,'worker-reply-prepare':20,'worker-post-message':21}");
replace('[source,contract,import.meta.filename].map', '[source,contract,import.meta.filename,'+[source,contract,import.meta.filename].map(p=>JSON.stringify(p.replaceAll('\\','/'))).join(',')+'].map');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(source),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({source,sourceSha256:hashFile(source),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated)},null,2));
await import(pathToFileURL(generated).href);
