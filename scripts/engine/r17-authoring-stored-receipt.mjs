// Validate ordinary persisted records, never label them as captured IPC replies.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)])):value;

export function verifyStoredAuthoringReceipt({proposal,before,after},stored,receipt){
 assert.equal(stored.id,proposal.id);assert.equal(stored.status,'applied');assert.equal(stored.reviewProtocol,'changeset-review/2');assert.equal(stored.proposalHash,proposal.proposalHash);
 assert.equal(stored.baseFingerprint,proposal.baseFingerprint);assert.equal(stored.reviewProtocol,proposal.reviewProtocol);
 assert.deepEqual(stored.files,proposal.files);assert.deepEqual(stored.operations,proposal.operations);assert.deepEqual(stored.selectedOperationIds,stored.operations.map(op=>op.id));
 assert(!stored.approval.authority,'This fixture requires ordinary human review');
 const approvalPayload={reviewProtocol:stored.reviewProtocol,changeId:stored.id,baseFingerprint:stored.baseFingerprint,operations:stored.operations,files:stored.files.map(({path,beforeHash,afterHash})=>({path,beforeHash,afterHash}))};
 assert.equal(stored.approval.contentHash,sha(JSON.stringify(canonical(approvalPayload))));
 const changed=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(path=>before[path]!==after[path]).sort();
 assert.deepEqual(changed,stored.files.map(file=>file.path).sort());
 for(const[side,key,state]of[['before','originalFiles',before],['after','approvedFiles',after]]){
  const expected=stored.files.filter(file=>file[side+'Hash']!==null);
  assert.deepEqual(stored[key].map(file=>file.path).sort(),expected.map(file=>file.path).sort());
  for(const diff of stored.files)assert.equal(state[diff.path]??null,diff[side+'Hash']);
  for(const file of stored[key]){
   const bytes=Buffer.from(file.content,'base64'),diff=expected.find(value=>value.path===file.path);
   assert.equal(bytes.toString('base64'),file.content);assert.equal(sha(bytes),diff[side+'Hash']);
   assert.equal(bytes.toString('utf8'),diff[side+'Text']);assert(Buffer.from(diff[side+'Text'],'utf8').equals(bytes));
  }
 }
 assert.equal(receipt.identity.id,stored.transactionId);assert.equal(receipt.identity.ownerId,proposal.id);assert.equal(receipt.identity.purpose,'apply');
 assert.deepEqual(receipt.files,stored.files.map(({path,beforeHash,afterHash})=>({path,beforeHash,afterHash})));
}
