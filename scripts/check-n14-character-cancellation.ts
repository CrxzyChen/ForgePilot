import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { startChangeSetPreviewWorker } from '../studio/workspace/changesets/preview-executor.ts';
import { startAnimationImportInspection, startAuthoringDocumentRead } from '../studio/model/model-import-preview-executor.ts';
const out=resolve('artifacts/engine-product/N14/02-character-authoring');
const f=JSON.parse(readFileSync(join(out,'prepare-after-03/fixture.json'),'utf8'));
const root=resolve(out,'prepare-before-01/project');
const change=JSON.parse(readFileSync(join(f.root,'.aigame/local/changes',f.importChangeSet.replace(':','_')+'.json'),'utf8'));
const scratch=()=>readdirSync(tmpdir()).filter(n=>n.startsWith('aigame-changeset-preview-')).sort();
const before=scratch(), cases=[];
for (const kind of ['proposal','inspection']) {
  let building=false;
  const controller=new AbortController();
  const options={signal:controller.signal,onProgress(phase:string){if(phase==='building'){building=true;controller.abort();}}};
  const task=kind==='proposal' ? startChangeSetPreviewWorker({kind:'changeset-preview',requestId:crypto.randomUUID(),projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),inspectorExecutable:resolve('target/debug/ai-game-player.exe'),proposal:{summary:change.summary,operations:change.operations}},options)
    : startAnimationImportInspection({kind:'animation-inspect',requestId:crypto.randomUUID(),projectRoot:root,inspectorExecutable:resolve('target/debug/ai-game-player.exe'),source:change.operations[0].input},options);
  await assert.rejects(task.result,(error:any)=>/CANCELLED/.test(error.code??error.diagnostic?.code));await task.closed;assert(building);
  assert.deepEqual(scratch(),before);cases.push(kind+'-cancelled-during-building-and-retired');
  console.log(cases.at(-1));
}
// A fresh owner must be admitted after cancellation; the returned source is exact.
const next=startAuthoringDocumentRead({kind:'authoring-document-read',requestId:crypto.randomUUID(),projectRoot:f.root,path:f.animationPath});
const value=await next.result;await next.closed;
assert.equal(JSON.parse(value.source).clips.length,4);assert.equal(value.hash,f.sourceHash);
cases.push('fresh-authoring-worker-after-retirement');
writeFileSync(join(out,'cancellation.json'),JSON.stringify({status:'PASS',cases},null,2));
