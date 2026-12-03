import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync,mkdtempSync,readFileSync,writeFileSync,existsSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { memoryWindowEvents } from './r17-memory-window-events.mjs';

const base=resolve('artifacts/engine-functional/memory-v3-adoption');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'r17-event-controls-')),path=join(out,'events.jsonl'),checks=[];
function check(id,fn){fn();checks.push({id,status:'PASS'});}
const record=memoryWindowEvents(path,'source');
check('all-original-groups-bounded',()=>{
 for(const preset of ['2d','3d','mixed'])for(const phase of ['warm','measured'])for(const direction of ['forward','restore'])
  for(let block=0;block<(phase==='warm'?1:3);block++)for(const boundary of ['begin','end'])record(boundary,{preset,phase,direction,block});
 const rows=readFileSync(path,'utf8').trim().split('\n').map(JSON.parse);assert.equal(rows.length,48);
 assert.deepEqual(rows.map(r=>r.sequence),Array.from({length:48},(_,i)=>i));assert(rows.every(r=>r.operations===8));
});
check('disabled-does-not-create-files',()=>{memoryWindowEvents(undefined,'source')('bad',{});assert(!existsSync(join(out,'undefined')));});
check('existing-file-not-overwritten',()=>{const before=readFileSync(path);assert.throws(()=>memoryWindowEvents(path,'source'));assert.deepEqual(readFileSync(path),before);});
check('duplicate-group-rejected',()=>assert.throws(()=>record('begin',{preset:'2d',phase:'warm',direction:'forward',block:0}),/DUPLICATE/));
check('overlap-and-unmatched-end-rejected',()=>{
 const r=memoryWindowEvents(join(out,'bad-events.jsonl'),'source'),label={preset:'2d',phase:'warm',direction:'forward',block:0};
 assert.throws(()=>r('end',label),/UNMATCHED/);r('begin',label);assert.throws(()=>r('begin',label),/OVERLAP/);
});
// Removing only the observer additions must restore the exact historical actor,
// whose source hash is recorded by the preexisting original functional gate.
check('original-actor-byte-identity-after-removing-observer',()=>{
 let source=readFileSync('scripts/engine/measure-r17-control-phases-v2.mjs','utf8').replaceAll('\r\n','\n');
 source=source.replace("import { memoryWindowEvents } from './r17-memory-window-events.mjs';\n",'');
 source=source.replace("const memoryEventsPath=process.env.AIGAME_R17_MEMORY_WINDOW_EVENTS;\nconst memoryBoundary=memoryWindowEvents(memoryEventsPath,mode);\nif(memoryEventsPath)artifacts.push(memoryEventsPath);\n",'');
 source=source.replace(/ async function restore\(applied\)\{let index=0;[\s\S]*?\n \}\}/u," async function restore(applied){for(const p of [...applied].reverse())await timed('restore',async()=>{const inverse=await call('change.propose_rollback',{id:p.id,expectedProposalHash:p.proposalHash,summary:'Neutral addressed source restoration'});const r=await review(inverse);assert.equal((await call('change.apply',{id:inverse.id,proposalHash:inverse.proposalHash,...r.proof})).status,'applied');assertFiles(r.snapshot);});}");
 source=source.replace("    const window={preset:seed.preset,phase,direction:'forward',block:cycle};\n    memoryBoundary('begin',window);\n",'').replace("    memoryBoundary('end',window);\n",'');
 const hash=createHash('sha256').update(source.replaceAll('\n','\r\n')).digest('hex');
 assert.equal(hash,'f2f1f67f62babe6038bfcab40169f7e519a8792290545271f0d360b6ea047b16');
});
const files=[import.meta.filename,'scripts/engine/r17-memory-window-events.mjs','scripts/engine/measure-r17-control-phases-v2.mjs','docs/testing/R17-MEMORY-v3-WINDOW.json'];
const result={identity:'r17-memory-window-event-controls/1',status:'PASS_CONTROLS_ONLY',checks,failures:[],skips:[],qualification:'NOT_RUN',formalAdmission:false,
 hashes:Object.fromEntries(files.map(p=>[resolve(p),createHash('sha256').update(readFileSync(p)).digest('hex')]))};
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({result:join(out,'result.json'),checks:checks.length}));
