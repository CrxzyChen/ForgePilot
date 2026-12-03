import assert from 'node:assert/strict';
import {join} from 'node:path';
import {statSync} from 'node:fs';
import {readJson} from './evidence.ts';
import {journalRows} from './verify-r17-workbench-long-session-phases.mjs';
export function verifyHistorySnapshotObservation(folder,expected){
 const path=join(folder,'snapshot-work.jsonl'),rows=journalRows(path),close=readJson(join(folder,'snapshot-observer-close.json')),ready=readJson(join(folder,'snapshot-observer-ready.json')),job=readJson(join(folder,'job.json'));assert.equal(ready.mainEntry,job.mainEntry);assert.equal(ready.versions.electron,'44.1.1');assert.equal(statSync(path).size,close.bytes);
 const starts=rows.filter(r=>r.kind==='snapshot-start'||r.kind==='query-start'),ends=rows.filter(r=>r.kind==='snapshot-end'||r.kind==='query-end'||r.kind==='snapshot-error'||r.kind==='query-error');assert.equal(starts.length,close.calls);assert.equal(new Set(starts.map(r=>r.id)).size,starts.length);assert.equal(ends.length,starts.length);for(const s of starts){const es=ends.filter(e=>e.id===s.id);assert.equal(es.length,1);assert.equal(es[0].ownerId,s.ownerId);assert(es[0].atMs>=s.atMs);}
 const channels=journalRows(join(folder,'channels.jsonl')),commands=channels.filter(r=>r.kind==='start'&&r.channel==='studio:workspace:execute'&&r.command==='history.undo'),phases=journalRows(join(folder,'phases.jsonl')).filter(p=>p.kind==='end'&&p.command==='history.undo');assert.equal(commands.length,expected);assert.equal(phases.length,expected);
 let owned=0,shared=0;const projections=[];
 for(const[i,ipc]of commands.entries()){
  const queries=rows.filter(r=>r.kind==='query-start'&&r.ipcId===ipc.id);assert.equal(queries.length,1);const q=queries[0],end=rows.find(r=>r.kind==='query-end'&&r.id===q.id);assert(end);assert.equal(end.root,job.root);
  const releases=rows.filter(r=>r.kind==='lock-released'&&r.ipcId===ipc.id);assert.equal(releases.length,1);assert(q.atMs>=releases[0].atMs);
  const snapshots=rows.filter(r=>r.kind==='snapshot-start'&&r.ownerId===q.ownerId&&r.atMs>=q.atMs&&r.atMs<=end.atMs);assert.equal(snapshots.length,1);const s=snapshots[0],se=rows.find(r=>r.kind==='snapshot-end'&&r.id===s.id);assert(se);assert.equal(se.root,job.root);assert.equal(se.files,end.files);assert(se.atMs<=end.atMs);assert(s.atMs>=releases[0].atMs);
  const names=phases[i].phases.records.filter(r=>r.phase==='registry-snapshot');
  if(s.ipcId===ipc.id){owned++;assert.equal(s.queryId,q.id);assert.equal(names.length,1);}else{shared++;assert.equal(names.length,0);const original=rows.find(r=>r.kind==='query-start'&&r.id===s.queryId),originalEnd=rows.find(r=>r.kind==='query-end'&&r.id===s.queryId);assert(original&&originalEnd);assert.equal(original.ownerId,q.ownerId);assert(original.atMs<=q.atMs&&originalEnd.atMs>=se.atMs);assert.notEqual(original.ipcId,ipc.id);}
  projections.push({ipcId:ipc.id,queryId:q.id,snapshotId:s.id,originQueryId:s.queryId,shared:s.ipcId!==ipc.id});
 }
 assert.equal(owned+shared,expected);assert.equal(new Set(projections.map(p=>p.snapshotId)).size,expected);return{commands:expected,queries:expected,actualProjections:expected,owned,shared,projections};
}
