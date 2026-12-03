/** Isolated observer: input admission and application on the main-process clock. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hashFile } from '../engine/evidence.ts';
const out = mkdtempSync(resolve('artifacts/engine-product/N08/input-queue-build-adapter-'));
const contract = resolve('docs/development/contracts/N08-INPUT-QUEUE-TIMELINE.json');
const records = [];
const hook = '(globalThis as any).__n08ScheduleTrace';
const events = {22:'input-command-main',23:'input-accepted',24:'input-submitted',25:'input-applied'};
const patches = [
  ['      return this.#queueInput(args);', `      const started=performance.now(),current=this.#session?.tick??-1,busyEnd=this.#busy?this.#endTick:-1;try{return this.#queueInput(args);}finally{${hook}(22,started,performance.now(),current,busyEnd);}`],
  ['    const inputSequence = this.#inputAudit.accept(tick, action, value, source);', `    const inputSequence = this.#inputAudit.accept(tick, action, value, source);{const now=performance.now();${hook}(23,now,now,tick,inputSequence);}`],
  ['      sequences.forEach((ids, i) => audit.submit(ids, first + i));', `      sequences.forEach((ids,i)=>{audit.submit(ids,first+i);for(const id of ids){const now=performance.now();${hook}(24,now,now,first+i,id);}});`],
  ['        if (first + i < committedEnd) audit.apply(ids, first + i);', `        if(first+i<committedEnd){audit.apply(ids,first+i);for(const id of ids){const now=performance.now();${hook}(25,now,now,first+i,id);}}`],
];
function derive(name, source, edit) {
  let code = readFileSync(source, 'utf8'); const edits = [];
  const replace = (before, after) => { assert.equal(code.split(before).length, 2, before); code = code.replace(before, after); edits.push({before,after}); };
  edit(replace);
  code = code.replace(/(^import[^\r\n]*?from )(['"])(\.{1,2}\/[^'"]+)\2/gm, (_m,p,_q,path) => p + JSON.stringify(pathToFileURL(resolve(dirname(source),path)).href));
  const generated = join(out, name+'.mjs'); writeFileSync(generated, code);
  records.push({source,sourceSha256:hashFile(source),generated,generatedSha256:hashFile(generated),edits});
  return generated;
}
const overlap = derive('overlap',resolve('scripts/engine-product/prepare-production-publication-overlap.mjs'),replace=>{
  replace("const native=derive(", 'control.edits.push(...'+JSON.stringify(patches)+');\nconst native=derive(');
  replace("kinds[21]='next-request-posted';", "kinds[21]='next-request-posted';"+Object.entries(events).map(([id,name])=>`kinds[${id}]='${name}';`).join(''));
  replace('[contract,owner,import.meta.filename]', '[contract,owner,import.meta.filename,'+JSON.stringify(contract)+','+JSON.stringify(import.meta.filename)+']');
});
const build = derive('build',resolve('scripts/engine-product/prepare-draw-backpressure-timeline.mjs'),replace=>{
  replace("resolve('scripts/engine-product/prepare-production-publication-overlap.mjs')",JSON.stringify(overlap));
});
writeFileSync(join(out,'method.json'),JSON.stringify({contract,contractSha256:hashFile(contract),observer:import.meta.filename,observerSha256:hashFile(import.meta.filename),events,patches,records},null,2));
await import(pathToFileURL(build).href);
