import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {createHash} from 'node:crypto';
import {dirname,join,relative,resolve} from 'node:path';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';

const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const ref=p=>({path:resolve(p),sha256:hash(p)});
const profilePath='docs/testing/R17-CHANGESET-LIST-WORK-v1.json',profile=read(profilePath),evidence=read(profile.evidence);
assert.equal(evidence.status,'SCOPED_RENDERER_DELIVERY_BOUNDARY_VERIFIED');assert.equal(hash(evidence.matrix.path),evidence.matrix.sha256);
const matrix=read(evidence.matrix.path),base=resolve('artifacts/engine-functional/r17-workbench-authoring-cost'),out=fs.mkdtempSync(join(base,'changeset-list-work-'));
const inputs=[ref(profilePath),ref(profile.evidence),ref(evidence.matrix.path)],cases=[];
const sources=[process.argv[1],profilePath,'studio/workspace/changesets/index.ts','studio/workspace/workspace-transaction-receipts.ts'];
const beforeSources=sources.map(ref);let error=null;
for(const p of sources){const dst=join(out,'sources',relative(process.cwd(),resolve(p)));fs.mkdirSync(dirname(dst),{recursive:true});fs.copyFileSync(p,dst);}
fs.writeFileSync(join(out,'before.json'),JSON.stringify({sources:beforeSources,nodeVersion:process.version,nodeExecutable:ref(process.execPath),scope:profile.scope},null,2)+'\n');
try{for(const preset of profile.presets){
 const cell=matrix.cells.find(c=>c.preset===preset),folder=dirname(cell.result),records=fs.readFileSync(join(folder,'transactions.jsonl'),'utf8').split('\n').filter(Boolean).slice(0,24).map(JSON.parse);
 inputs.push(ref(join(folder,'transactions.jsonl')));assert.equal(records.length,24);
 const retained=records.map(t=>{
  const p=join(folder,'project/.aigame/local/changes',t.proposal.id.replace(':','_')+'.json'),raw=fs.readFileSync(p,'utf8'),stored=JSON.parse(raw),receiptPath=join(folder,'project/.aigame/local/transaction-receipts',stored.transactionId+'.json'),receipt=read(receiptPath);
  assert.equal(stored.status,'applied');assert.equal(receipt.identity.ownerId,stored.id);inputs.push(ref(p),ref(receiptPath));return{stored,raw,receipt};
 });
 for(const count of profile.recordCounts){
  const root=join(out,preset+'-'+count),changes=join(root,'.aigame/local/changes');fs.mkdirSync(changes,{recursive:true});
  const selected=retained.slice(0,count),receipts=new Map(selected.map(v=>[v.receipt.identity.id,v.receipt]));
  for(const v of selected)fs.writeFileSync(join(changes,v.stored.id.replace(':','_')+'.json'),v.raw);
  // Deliberate unit test double: no claim of actual locking, history reload,
  // native execution or crash recovery. Actual persisted receipt data is used.
  const registry={withTransactionReceipts(identities,callback){return callback(identities.map(identity=>receipts.get(identity.id)??null));}};
  const service=new StudioChangeSetService({projectRoot:root,kernelCliPath:'unused-unit-fixture',registry});
  const expected=selected.map(({stored})=>{const{approvedFiles:_approved,originalFiles:_original,...publicValue}=stored;return publicValue;}).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  function measure(){
   const work={directoryEnumerations:0,storedFileReads:0,base64Decodes:0,decodedBytes:0,structuredClones:0},originalRead=fs.readFileSync,originalDir=fs.readdirSync,originalFrom=Buffer.from,originalClone=globalThis.structuredClone;
   fs.readFileSync=function(path,...args){if(typeof path==='string'&&dirname(path)===changes)work.storedFileReads++;return Reflect.apply(originalRead,fs,[path,...args]);};
   fs.readdirSync=function(path,...args){if(path===changes)work.directoryEnumerations++;return Reflect.apply(originalDir,fs,[path,...args]);};
   Buffer.from=function(...args){const value=Reflect.apply(originalFrom,Buffer,args);if(args[1]==='base64'){work.base64Decodes++;work.decodedBytes+=value.length;}return value;};
   globalThis.structuredClone=function(...args){work.structuredClones++;return Reflect.apply(originalClone,globalThis,args);};
   syncBuiltinESMExports();
   let value;
   try{value=service.list();}finally{fs.readFileSync=originalRead;fs.readdirSync=originalDir;Buffer.from=originalFrom;globalThis.structuredClone=originalClone;syncBuiltinESMExports();}
   work.completePublicReturnBytes=Buffer.byteLength(JSON.stringify(value));return{value,work};
  }
  const first=measure();assert.deepEqual(first.value,expected);first.value[0].summary='Caller mutation';first.value[0].files[0].path='caller/changed';
  const repeated=measure();assert.deepEqual(repeated.value,expected);
  const edit=selected[0],editPath=join(changes,edit.stored.id.replace(':','_')+'.json');fs.utimesSync(editPath,1700000000,1700000000);const before=fs.statSync(editPath),summary=(edit.stored.summary[0]==='N'?'n':'N')+edit.stored.summary.slice(1),changed=edit.raw.replace('"summary": '+JSON.stringify(edit.stored.summary),'"summary": '+JSON.stringify(summary));
  assert.equal(Buffer.byteLength(changed),Buffer.byteLength(edit.raw));assert.notEqual(changed,edit.raw);assert.deepEqual(JSON.parse(changed),{...edit.stored,summary});fs.writeFileSync(editPath,changed);fs.utimesSync(editPath,1700000000,1700000000);const after=fs.statSync(editPath);assert.equal(after.size,before.size);assert.equal(after.mtimeMs,before.mtimeMs);
  const external=measure(),changedExpected=expected.map(v=>v.id===edit.stored.id?{...v,summary}:v);assert.deepEqual(external.value,changedExpected);
  fs.writeFileSync(editPath,edit.raw);for(const v of selected)assert.equal(fs.readFileSync(join(changes,v.stored.id.replace(':','_')+'.json'),'utf8'),v.raw);
  const expectedDecodes=selected.reduce((n,v)=>n+(v.stored.approvedFiles?.length??0)+(v.stored.originalFiles?.length??0),0);
  cases.push({preset,recordCount:count,expectedPresentBinaryBodies:expectedDecodes,calls:[['first',first],['unchanged',repeated],['external-edit',external]].map(([kind,r])=>({kind,work:r.work,zeroUnusedBinaryDecodeTarget:r.work.base64Decodes===0?'PASS':'FAIL'})),semantics:'PASS',sameLengthSameMtimeEdit:{size:after.size,mtimeMs:after.mtimeMs},ordinaryEvidenceUntouched:true});
 }
}
assert.equal(cases.length,9);
for(const item of inputs)assert.equal(hash(item.path),item.sha256,item.path);
assert.deepEqual(sources.map(ref),beforeSources);
}catch(cause){error=String(cause.stack??cause);}
const misses=cases.flatMap(c=>c.calls).filter(c=>c.zeroUnusedBinaryDecodeTarget==='FAIL').length;
const report={status:error?'COLLECTION_FAILED':'SCOPED_LIST_WORK_BASELINE_COLLECTED',error,sources:beforeSources,inputs,cases,zeroDecodeTarget:error?'NOT_RUN':misses?'FAIL':'PASS',targetFailures:misses,scope:profile.scope,qualification:'NOT_RUN',formalAdmission:false};
fs.writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({result:ref(join(out,'result.json')),cases:cases.length,targetFailures:misses}));
process.exitCode=error?1:0;
