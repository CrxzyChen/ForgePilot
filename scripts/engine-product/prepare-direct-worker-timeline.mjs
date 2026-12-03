/** Adapt the existing complete phase observer to the current direct pipe path. */
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from '../engine/evidence.ts';
const template=resolve('scripts/engine-product/prepare-studio-compound-timeline.mjs');
const contract=resolve('docs/development/contracts/N08-DIRECT-WORKER-TIMELINE.json');
const out=mkdtempSync(resolve('artifacts/engine-product/N08/direct-worker-timeline-adapter-'));
let code=readFileSync(template,'utf8');
function replace(before,after){assert.equal(code.split(before).length,2,before);code=code.replace(before,after);}
replace("resolve('docs/development/contracts/N08-COMPOUND-TIMELINE.json')",JSON.stringify(contract));
const start=code.indexOf("const main = edits.find(item => item.file === 'studio/runtime-host/native-session-host.ts');"),end=code.indexOf('const kinds = ',start);
assert(start>0&&end>start);
const hook='(globalThis as unknown as {__n08WorkerTrace:(kind:string,start:number,end:number,tick:number)=>void}).__n08WorkerTrace';
const direct={file:'studio/runtime-host/worker-native-pipe-process.ts',edits:[
  ['  #pid: number | undefined;','  #pid: number | undefined;\n  #n08Ordinal = 0;'],
  ['    try { return this.#io!.write(frame); }',`    try { const start=performance.now(),ordinal=++this.#n08Ordinal;const written=this.#io!.write(frame);${hook}('worker-native-write',start,performance.now(),ordinal);return written; }`],
  ["          socket.on('data', (chunk: Buffer) => {",`          socket.on('data', (chunk: Buffer) => {if(index===0){const now=performance.now();${hook}('worker-native-arrival',now,now,this.#n08Ordinal);}`],
]};
code=code.slice(0,start)+'edits.push('+JSON.stringify(direct)+');\n'+code.slice(end);
replace("const kinds = {'worker-pose-inflate': 7", "const kinds = {'worker-native-write':23,'worker-native-arrival':24,'worker-pose-inflate': 7");
replace("{...kinds, 'main-native-stdin-write': 23, 'main-native-stdout-forward': 24}",'kinds');
replace('[workerSource, contract, import.meta.filename]','[workerSource, contract, import.meta.filename,'+[template,import.meta.filename].map(p=>JSON.stringify(p.replaceAll('\\','/'))).join(',')+']');
code=code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm,(_m,prefix,_q,p)=>prefix+JSON.stringify(pathToFileURL(resolve(dirname(template),p)).href));
const generated=join(out,'prepare.mjs');writeFileSync(generated,code);
writeFileSync(join(out,'derivation.json'),JSON.stringify({template,templateSha256:hashFile(template),contract,contractSha256:hashFile(contract),generated,generatedSha256:hashFile(generated),direct},null,2));
await import(pathToFileURL(generated).href);
