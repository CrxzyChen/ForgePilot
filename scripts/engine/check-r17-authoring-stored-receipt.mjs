import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {verifyStoredAuthoringReceipt} from './r17-authoring-stored-receipt.mjs';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const ref=path=>({path:resolve(path),sha256:createHash('sha256').update(readFileSync(path)).digest('hex')});
assert(process.argv[2],'Pass the completed boundary verification');
const verifiedPath=resolve(process.argv[2]),verified=read(verifiedPath);
assert.equal(verified.status,'SCOPED_RENDERER_DELIVERY_BOUNDARY_VERIFIED');assert.deepEqual(ref(verified.matrix.path),verified.matrix);
const matrix=read(verified.matrix.path),cases=[],inputs=[],controls=[];let example;
for(const cell of matrix.cells){
 const folder=dirname(cell.result),transactionsPath=join(folder,'transactions.jsonl');inputs.push(ref(transactionsPath));
 const transactions=readFileSync(transactionsPath,'utf8').trim().split('\n').slice(0,24).map(JSON.parse);assert.equal(transactions.length,24);
 for(const transaction of transactions){
  const storedPath=join(folder,'project/.aigame/local/changes',transaction.proposal.id.replace(':','_')+'.json'),stored=read(storedPath);
  const receiptPath=join(folder,'project/.aigame/local/transaction-receipts',stored.transactionId+'.json'),receipt=read(receiptPath);
  verifyStoredAuthoringReceipt(transaction,stored,receipt);inputs.push(ref(storedPath),ref(receiptPath));
  cases.push({preset:cell.preset,cycle:transaction.cycle,slot:transaction.slot});
  if(!example&&transaction.slot===1)example={transaction,stored,receipt};
 }
}
const reject=(name,mutate)=>{const value=structuredClone(example);mutate(value);assert.throws(()=>verifyStoredAuthoringReceipt(value.transaction,value.stored,value.receipt),assert.AssertionError);controls.push(name);};
reject('proposal-hash-substituted-for-approval',v=>{v.stored.approval.contentHash=v.stored.proposalHash;});
reject('changed-proposal-base',v=>{v.stored.baseFingerprint='0'.repeat(64);});
reject('different-selected-operation',v=>{v.stored.selectedOperationIds=[];});
reject('corrupt-approved-bytes',v=>{v.stored.approvedFiles[0].content=Buffer.from('invalid').toString('base64');});
reject('wrong-source-hash',v=>{v.transaction.after[v.stored.files[0].path]='0'.repeat(64);});
reject('extra-source-edit',v=>{v.transaction.after['unrelated.txt']='0'.repeat(64);});
reject('foreign-transaction-owner',v=>{v.receipt.identity.ownerId='changeset:other';});
reject('wrong-transaction-purpose',v=>{v.receipt.identity.purpose='rollback';});
reject('wrong-original-byte-side',v=>{v.stored.originalFiles[0].content=v.stored.approvedFiles[0].content;});
assert.equal(cases.length,72);assert.equal(controls.length,9);
const out=mkdtempSync(join(dirname(dirname(verifiedPath)),'stored-receipt-checked-'));
const report={status:'SCOPED_DURABLE_RECORD_CHECKER_VERIFIED',verification:ref(verifiedPath),sources:[ref(process.argv[1]),ref('scripts/engine/r17-authoring-stored-receipt.mjs')],inputs,cases,rejectedControls:controls,scope:'First24retained real GUI transactions per preset. Ordinary persistent before/after bytes and approval/transaction hashes, not IPC delivery. Pair runtime remains NOT_RUN.',qualification:'NOT_RUN',formalAdmission:false};
writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({result:ref(join(out,'result.json')),cases:cases.length,rejectedControls:controls}));
