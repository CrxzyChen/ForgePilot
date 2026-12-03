import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { StudioChangeSetService } from '../../studio/workspace/changesets/index.ts';
import { changeTransactionIdentity } from '../../studio/workspace/workspace-transaction-receipts.ts';

const stage=process.argv[2];assert(['baseline','candidate'].includes(stage));
const hash=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const read=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const contractPath='docs/testing/R17-CHANGE-PUBLIC-READ-v1.json',contract=read(contractPath);
for(const r of [contract.sourceBefore,contract.storedSeed])assert.equal(hash(r.path),r.sha256);
if(stage==='baseline')assert.equal(hash(contract.target),contract.sourceBefore.sha256);
const out=fs.mkdtempSync(resolve('artifacts/engine-functional/r17-change-public-read/'+stage+'-'));
const oraclePath=join(out,'oracle.mjs');
const buildOptions={bundle:true,platform:'node',format:'esm',packages:'external',logLevel:'silent',metafile:true};
await build({...buildOptions,stdin:{contents:fs.readFileSync(contract.sourceBefore.path,'utf8'),resolveDir:resolve('studio/workspace/changesets'),loader:'ts'},outfile:oraclePath});
const {StudioChangeSetService:Original}=await import(pathToFileURL(oraclePath).href);
const deps=await build({...buildOptions,entryPoints:[process.argv[1]],write:false});
const inputs=[process.argv[1],contractPath,contract.sourceBefore.path,contract.storedSeed.path,process.execPath,'package-lock.json',...Object.keys(deps.metafile.inputs)];
const hashes=Object.fromEntries(inputs.map(p=>[resolve(p),hash(p)]));
const seed=()=>read(contract.storedSeed.path);
const cases=[],work=[];
function check(id,run){try{run();cases.push({id,status:'PASS'});}catch(e){cases.push({id,status:'FAIL',error:String(e.stack??e)});}}
function setup(name,Type,value,receipts={}){
 const root=join(out,name),path=join(root,'.aigame/local/changes',seed().id.replace(':','_')+'.json');
 fs.mkdirSync(dirname(path),{recursive:true});fs.writeFileSync(path,JSON.stringify(value));
 // Unit receipt port only. Actual transaction locking and process-crash coverage
 // are provided separately by the unchanged original recovery suite.
 const registry={withTransactionReceipts(ids,callback){return callback(ids.map(i=>receipts[i.purpose]??null));}};
 return{root,path,service:new Type({projectRoot:root,registry,kernelCliPath:'unused-unit-fixture'})};
}
function observe(owner,id=seed().id){
 let value,error;
 try{value=owner.service.read(id);}catch(e){error={name:e.name,code:e.code};}
 const raw=fs.existsSync(owner.path)?fs.readFileSync(owner.path,'utf8'):null;
 const auditPath=join(owner.root,'.aigame/audit.jsonl');
 const audit=fs.existsSync(auditPath)?fs.readFileSync(auditPath,'utf8').trim().split('\n').filter(Boolean).map(l=>{
  const{timestamp:_timestamp,...event}=JSON.parse(l);return event;
 }):[];
 return{value,error,raw,audit};
}
function pair(id,value,receipts={},act=owner=>observe(owner)){
 const owners=[Original,StudioChangeSetService].map((Type,i)=>setup(id+'-'+i,Type,value,receipts));
 const results=owners.map(act);assert.deepEqual(results[1],results[0]);return{owners,results};
}
function receipt(value,purpose,mismatch=false){
 return{schemaVersion:'1.0.0',identity:changeTransactionIdentity(value.id,value.approval.contentHash,purpose),committedAt:'2026-10-17T00:00:00Z',
 files:value.files.map(f=>({path:f.path,beforeHash:mismatch?'f'.repeat(64):purpose==='apply'?f.beforeHash:f.afterHash,afterHash:purpose==='apply'?f.afterHash:f.beforeHash}))};
}
function measure(owner){
 const counts={storedReads:0,base64Decodes:0,decodedBytes:0,structuredClones:0};
 const oldRead=fs.readFileSync,oldFrom=Buffer.from,oldClone=globalThis.structuredClone;
 fs.readFileSync=function(p,...args){if(p===owner.path)counts.storedReads++;return Reflect.apply(oldRead,fs,[p,...args]);};
 Buffer.from=function(...args){const value=Reflect.apply(oldFrom,Buffer,args);if(args[1]==='base64'){counts.base64Decodes++;counts.decodedBytes+=value.length;}return value;};
 globalThis.structuredClone=function(...args){counts.structuredClones++;return Reflect.apply(oldClone,globalThis,args);};
 syncBuiltinESMExports();let value;
 try{value=owner.service.read(seed().id);}finally{fs.readFileSync=oldRead;Buffer.from=oldFrom;globalThis.structuredClone=oldClone;syncBuiltinESMExports();}
 return{value,counts};
}
for(const status of ['awaitingApproval','approved','applied','tested','failed','rolledBack','rejected'])check('public-value-'+status,()=>{
 const value={...seed(),status};if(status==='awaitingApproval')value.approval=null;
 pair(status,value);
});
check('caller-mutation-and-same-size-same-mtime-external-update',()=>{
 pair('mutation',seed(),{},owner=>{
  const first=owner.service.read(seed().id);first.summary='caller';first.files[0].path='caller/path';first.operations[0].command='caller.command';first.approval.contentHash='caller';
  const second=observe(owner);const value=read(owner.path);const raw=fs.readFileSync(owner.path,'utf8');
  value.summary=(value.summary[0]==='X'?'Y':'X')+value.summary.slice(1);const changed=JSON.stringify(value);assert.equal(Buffer.byteLength(changed),Buffer.byteLength(raw));
  fs.utimesSync(owner.path,1700000000,1700000000);const before=fs.statSync(owner.path);fs.writeFileSync(owner.path,changed);fs.utimesSync(owner.path,1700000000,1700000000);
  assert.equal(fs.statSync(owner.path).mtimeMs,before.mtimeMs);return{second,external:observe(owner)};
 });
});
for(const [name,body] of Object.entries({null:null,missing:undefined,arrayContent:[{path:'x',content:[1,2,3]}],bufferContent:[{path:'x',content:{type:'Buffer',data:[1,2]}}],numberContent:[{path:'x',content:7}],nullFile:[null],notArray:'text'}))check('noncanonical-body-'+name,()=>pair('body-'+name,{...seed(),approvedFiles:body}));
for(const purpose of ['apply','rollback','compensate'])check('receipt-recovery-'+purpose,()=>{
 const value={...seed(),status:purpose==='apply'?'approved':'applied'};
 const {results}=pair('recovery-'+purpose,value,{[purpose]:receipt(value,purpose)});
 assert.equal(results[1].value.status,purpose==='apply'?'applied':'rolledBack');assert.equal(results[1].audit.length,1);
});
check('receipt-mismatch',()=>{
 const value={...seed(),status:'approved'};const{results}=pair('mismatch',value,{apply:receipt(value,'apply',true)});
 assert.equal(results[1].error.code,'CHANGESET_RECEIPT_MISMATCH');assert.equal(results[1].audit.length,0);
});
check('committed-applied-no-new-recovery',()=>{
 const value={...seed(),status:'applied'};const{results}=pair('committed',value,{apply:receipt(value,'apply')});assert.equal(results[1].audit.length,0);
});
for(const kind of ['invalid-id','missing-record','invalid-json','mismatched-stored-id'])check(kind,()=>pair(kind,seed(),{},owner=>{
 if(kind==='missing-record')fs.unlinkSync(owner.path);
 if(kind==='invalid-json')fs.writeFileSync(owner.path,'{');
 if(kind==='mismatched-stored-id')fs.writeFileSync(owner.path,JSON.stringify({...seed(),id:'changeset:bbbb'}));
 return observe(owner,kind==='invalid-id'?'../../outside':seed().id);
}));
check('canonical-read-avoids-unused-bodies-and-copy',()=>{
 const value={...seed(),status:'applied',approvedFiles:[{path:'payload.bin',content:Buffer.alloc(2*1024*1024,1).toString('base64')}],originalFiles:[{path:'payload.bin',content:Buffer.alloc(2*1024*1024,2).toString('base64')}]};
 const owners=[Original,StudioChangeSetService].map((Type,i)=>setup('work-'+i,Type,value));
 const rows=owners.map(measure);assert.deepEqual(rows[1].value,rows[0].value);work.push(...rows.map((r,i)=>({owner:i===0?'old-source-oracle':'candidate',...r.counts})));
 assert.equal(rows[0].counts.decodedBytes,4*1024*1024);assert.equal(rows[0].counts.structuredClones,1);
 assert.deepEqual(rows[1].counts,{storedReads:1,base64Decodes:0,decodedBytes:0,structuredClones:0});
});
const changedInputs=Object.entries(hashes).filter(([p,h])=>hash(p)!==h).map(([p])=>p);
const result={identity:contract.identity,stage,status:cases.every(c=>c.status==='PASS')&&!changedInputs.length?'PASS_PUBLIC_READ_WORK_AND_PARITY':'FAIL_PUBLIC_READ_WORK_OR_PARITY',cases,work,hashes,changedInputs,qualification:'NOT_RUN',formalAdmission:false};
const path=join(out,'result.json');fs.writeFileSync(path,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({path,status:result.status,passed:cases.filter(c=>c.status==='PASS').length,total:cases.length,failures:cases.filter(c=>c.status!=='PASS'),work}));
process.exitCode=result.status==='PASS_PUBLIC_READ_WORK_AND_PARITY'?0:1;
