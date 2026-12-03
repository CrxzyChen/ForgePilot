/** Real files and existing transaction owner; bounded write/cleanup fault injection. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {resolve,join,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
const [attempt,mode='candidate']=process.argv.slice(2);assert(attempt&&['baseline','candidate'].includes(mode));
const out=resolve('artifacts/engine-product/N14/06-save-recovery',attempt);assert(!fs.existsSync(out));fs.mkdirSync(out,{recursive:true});
const source=mode==='baseline'?'artifacts/engine-product/N14/06-save-recovery/before/':'';
const {WorkspaceTransactions}=await import(pathToFileURL(resolve(source+'studio/workspace/transactions/index.ts')));
const {writeAtomicJson}=await import(pathToFileURL(resolve(source+'studio/workspace/transactions/persistence.ts')));
const originalWrite=fs.writeFileSync,originalRemove=fs.rmSync;
const failure=Object.assign(new Error('N14 bounded partial write'),{code:'ENOSPC'});
const cleanupFailure=Object.assign(new Error('N14 bounded cleanup denial'),{code:'EACCES'});
let fault='none',observed=[];
fs.writeFileSync=function(path,value,...args){
 if((fault==='json'&&String(path).endsWith('.tmp'))||(fault.startsWith('source')&&String(path).endsWith('.aigame-tmp'))){
  originalWrite(path,Buffer.from(value).subarray(0,3));observed.push(String(path));throw failure;
 }
 return originalWrite(path,value,...args);
};
fs.rmSync=function(path,...args){if(fault==='source-cleanup'&&String(path).endsWith('.aigame-tmp'))throw cleanupFailure;return originalRemove(path,...args);};
syncBuiltinESMExports();
const rows=[];const put=(name,value)=>originalWrite(join(out,name),JSON.stringify(value,null,2)+'\n');
try{
 const json=join(out,'receipt.json');writeAtomicJson(json,{prior:true});fault='json';assert.throws(()=>writeAtomicJson(json,{new:true}),e=>e===failure);fault='none';
 assert.deepEqual(JSON.parse(fs.readFileSync(json)),{prior:true});const jsonTemporary=observed.at(-1);assert.equal(fs.existsSync(jsonTemporary),mode==='baseline');
 rows.push({name:'partial-json-write-preserves-prior-and-retires-only-owned-temporary',status:mode==='baseline'?'FAIL_REPRODUCED':'PASS',temporary:jsonTemporary});
 const root=join(out,'project');fs.mkdirSync(join(root,'docs'),{recursive:true});const path='docs/notes.md',absolute=join(root,path);originalWrite(absolute,'before');
 const before=[{path,content:'before'}],after=[{path,content:'after'}];const tx=new WorkspaceTransactions(root,()=>{});
 fault='source';assert.throws(()=>tx.commit('edit notes',before,after),e=>e===failure);fault='none';assert.equal(fs.readFileSync(absolute,'utf8'),'before');
 const temporary=observed.at(-1);assert.equal(fs.existsSync(temporary),mode==='baseline');assert(fs.existsSync(join(root,'.aigame/local/pending-workspace-transaction.json')));
 let reopened=new WorkspaceTransactions(root,()=>{});assert(!fs.existsSync(join(root,'.aigame/local/pending-workspace-transaction.json')));assert.equal(fs.readFileSync(absolute,'utf8'),'before');
 reopened.commit('retry',before,after);reopened=new WorkspaceTransactions(root,()=>{});assert.equal(fs.readFileSync(absolute,'utf8'),'after');reopened.undo();assert.equal(fs.readFileSync(absolute,'utf8'),'before');reopened.redo();assert.equal(fs.readFileSync(absolute,'utf8'),'after');
 originalWrite(absolute,'external');assert.throws(()=>reopened.undo(),e=>e.code==='WORKSPACE_HISTORY_CONFLICT');assert.equal(fs.readFileSync(absolute,'utf8'),'external');
 rows.push({name:'partial-source-write-pending-recovery-retry-reopen-history-and-external-conflict',status:mode==='baseline'?'FAIL_REPRODUCED':'PASS',temporary});
 if(mode==='candidate'){
  originalWrite(absolute,'after');fault='source-cleanup';assert.throws(()=>reopened.commit('dual failure',after,before),e=>e.code==='ENOSPC'&&e.cause===failure&&e.errors[0]===failure&&e.errors[1]===cleanupFailure&&e.temporary===observed.at(-1));fault='none';
  const retained=observed.at(-1);assert(fs.existsSync(retained));originalRemove(retained);new WorkspaceTransactions(root,()=>{});assert.equal(fs.readFileSync(absolute,'utf8'),'after');
  rows.push({name:'cleanup-denial-keeps-primary-code-cause-and-addressable-temporary',status:'PASS'});
 }
 put('result.json',{status:mode==='baseline'?'EXPECTED_FAILURE_REPRODUCED':'PASS',rows,scope:'Real temporary-file I/O with explicit bounded fault injection, not physical disk exhaustion or power-loss qualification.'});console.log(JSON.stringify({out,mode,rows}));
}finally{fs.writeFileSync=originalWrite;fs.rmSync=originalRemove;syncBuiltinESMExports();}
