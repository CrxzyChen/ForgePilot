import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join,resolve,relative,dirname} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
const paths=process.argv.slice(2).map(p=>resolve(p));assert.equal(paths.length,2);const reports=paths.map(readJson),fixture=readJson('artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json'),historyPath='artifacts/engine-functional/r17-workbench-long-session-repaired/diagnostic-erBZ0g/result.json';assert.equal(hashFile(historyPath),'5709396b55ee783b3339c148b409d5a9555e1b41ba9f10563f3d8ab3673ffb63');const history=readJson(historyPath),historyRow=readJson(history.cells[0].result),historyRoot=join(dirname(history.cells[0].result),'project');
const coverage=[];
for(const[index,r]of reports.entries()){
 assert.equal(r.identity,'r17-history-snapshot-work/1');assert.equal(r.stage,index?'candidate':'baseline');assert.equal(r.status,index?'SCOPED_HISTORY_SNAPSHOT_WORK_PASSED':'BASELINE_WORK_TARGET_FAILED');assert.equal(r.targetFailures.length,index?0:8);assert.deepEqual(r.changedInputs,[]);
 for(const[p,h]of Object.entries(r.bindings)){const source=index?p:r.sources[p]?.path??p;assert.equal(hashFile(source),h,p);if(r.sources[p])assert.equal(r.sources[p].sha256,h);}
 assert.deepEqual(r.cases.map(c=>[c.preset,c.historySize]),[['2d',0],['3d',0],['mixed',0],['mixed',864]]);
 for(const c of r.cases){
  assert.equal(c.status,'PASS');assert.deepEqual(c.commands.map(c=>c.command),['history.undo','history.redo']);
  const actual=Object.fromEntries(walk(c.root).map(p=>[relative(c.root,p).replaceAll('\\','/'),hashFile(p)]).filter(([p])=>!p.startsWith('.git/')&&!p.startsWith('.aigame/'))),expected=c.historySize?historyRow.initial:fixture.presets.find(p=>p.preset===c.preset).sourceHashes;assert.deepEqual(actual,expected);
  if(c.historySize)for(const t of historyRow.transactions)for(const f of [t.storedProposal,t.transactionReceipt]){assert.equal(hashFile(f.path),f.sha256);assert.equal(hashFile(join(c.root,relative(historyRoot,f.path))),f.sha256);}
  for(const command of c.commands){assert.equal(command.snapshotCalls,index?1:2);assert.equal(command.proposalReads,c.historySize*(index?1:2));assert.equal(command.target,index?'PASS':'FAIL');assert.equal(command.sourceMatches,true);assert.equal(command.finalSnapshotMatches,true);assert.equal(command.freshGitStatus,command.command==='history.undo'?'clean':'modified');const phases=command.phases;assert.equal(phases.state,'SUCCEEDED');assert.equal(phases.complete,true);assert.equal(phases.droppedRecords,0);assert(phases.records.every(p=>p.status==='SUCCEEDED'&&p.endMs>=p.startMs));const snapshots=phases.records.filter(p=>p.phase==='registry-snapshot'),releases=phases.records.filter(p=>p.phase==='lock-release-wait');assert.equal(snapshots.length,1);assert.equal(releases.length,1);if(index)assert(snapshots[0].startMs>=releases[0].endMs);else assert(snapshots[0].endMs<=releases[0].startMs);}
 }
 coverage.push({stage:r.stage,report:{path:paths[index],sha256:hashFile(paths[index])},cases:4,undo:4,redo:4,workTargetFailures:r.targetFailures.length});
}
assert.deepEqual(reports[0].cases.map(c=>c.commands.map(v=>v.phases.records.map(p=>p.phase).sort())),reports[1].cases.map(c=>c.commands.map(v=>v.phases.records.map(p=>p.phase).sort())));
const result={status:'SCOPED_HISTORY_SNAPSHOT_WORK_VERIFIED',coverage,verifier:{path:resolve(process.argv[1]),sha256:hashFile(process.argv[1])},historyBinding:{path:resolve(historyPath),sha256:hashFile(historyPath)},qualification:'NOT_RUN',formalAdmission:false};const out=join(dirname(paths[1]),'work-verified.json');writeFileSync(out,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({verified:out,coverage}));
