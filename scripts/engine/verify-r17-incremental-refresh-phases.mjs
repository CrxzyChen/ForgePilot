import assert from 'node:assert/strict';
import {join} from 'node:path';
import {readFileSync} from 'node:fs';
import {readJson} from './evidence.ts';
import {journalRows,verifyPhaseEnd} from './verify-r17-workbench-long-session-phases.mjs';
export function verifyPhaseJournal(folder,n){
 const path=join(folder,'phases.jsonl'),rows=journalRows(path),starts=new Map(),ends=new Map();
 for(const row of rows){if(row.kind==='start'){assert.equal(row.id,starts.size);assert(!starts.has(row.id));starts.set(row.id,row);}else{assert(!ends.has(row.id));assert(starts.has(row.id));const s=starts.get(row.id);for(const k of ['channel','command','startedMs'])assert.deepEqual(row[k],s[k]);verifyPhaseEnd(row);ends.set(row.id,row);}}
 assert.equal(starts.size,ends.size);const endRows=[...ends.values()],proposals=endRows.filter(r=>r.command==='change.propose'),undos=endRows.filter(r=>r.command==='history.undo'),lists=endRows.filter(r=>!r.command);
 assert.equal(proposals.length,n);assert.equal(undos.length,n);assert(lists.length>=1); // Initialization still reads the complete history; ordinary record invalidations are checked separately.assert.equal(new Set(proposals.map(r=>r.proposalId)).size,n);assert.equal(new Set(proposals.map(r=>r.tasks.records[0].requestId)).size,n);
 const close=readJson(join(folder,'phase-close.json'));assert.equal(close.status,'CLOSED');assert.equal(close.calls,ends.size);assert.equal(close.phaseBytes,Buffer.byteLength(readFileSync(path)));
 return {proposals:proposals.length,undos:undos.length,lists:lists.length,completeCalls:ends.size,phaseBytes:close.phaseBytes};
}
