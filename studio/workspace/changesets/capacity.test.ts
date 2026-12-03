import assert from 'node:assert/strict';
import {test} from 'node:test';
import {assertChangeSetProposalBudget,assertChangeSetFileBudget,assertChangeSetSnapshotFileBudget} from './proposal-admission.ts';
import {changeCommands} from '../../commands/domains/changesets.ts';
import type {ChangeSetProposalInput} from '../../contracts/commands/changesets.ts';

const batch = (count:number): ChangeSetProposalInput => ({capacity:'changeset-capacity/2',summary:'Make one chapter',operations:Array.from({length:count},()=>({command:'scene.object.create',input:{name:'Room'}}))});
void test('selected capacity admits the whole chapter while legacy and new overflow remain rejected',()=>{
 assertChangeSetProposalBudget(batch(64));
 assert.throws(()=>assertChangeSetProposalBudget({...batch(17),capacity:undefined}),{code:'CHANGESET_OPERATION_BUDGET_EXCEEDED'});
 assert.throws(()=>assertChangeSetProposalBudget(batch(65)),{code:'CHANGESET_OPERATION_BUDGET_EXCEEDED'});
 assertChangeSetFileBudget(32,'changeset-capacity/2');
 assert.throws(()=>assertChangeSetFileBudget(17),{code:'CHANGESET_FILE_BUDGET_EXCEEDED'});
 assert.throws(()=>assertChangeSetFileBudget(33,'changeset-capacity/2'),{code:'CHANGESET_FILE_BUDGET_EXCEEDED'});
});
void test('additional operations share the old total byte envelope and retain per-operation admission',()=>{
 const input={text:'a'.repeat(4*1024*1024-100)};
 const proposal=batch(17);proposal.operations=Array.from({length:17},()=>({command:'project.file.create',input}));
 assert.throws(()=>assertChangeSetProposalBudget(proposal),{code:'CHANGESET_TOTAL_INPUT_BUDGET_EXCEEDED'});
 assert.throws(()=>assertChangeSetProposalBudget({...batch(1),operations:[{command:'x',input:{text:'a'.repeat(4*1024*1024)}}]}),{code:'CHANGESET_INPUT_BUDGET_EXCEEDED'});
});
void test('capacity does not reclassify resource files or accept unknown versions',()=>{
 const sources=Array.from({length:32},(_,i)=>`src/${i}.json`),resources=new Set(Array.from({length:512},(_,i)=>`assets/${i}.bin`));
 assertChangeSetSnapshotFileBudget([...sources,...resources],new Set(),resources,'changeset-capacity/2');
 assert.throws(()=>assertChangeSetSnapshotFileBudget([...sources,...resources],new Set(),new Set(),'changeset-capacity/2'),{code:'CHANGESET_FILE_BUDGET_EXCEEDED'});
 assert.throws(()=>assertChangeSetProposalBudget({...batch(1),capacity:'unknown'} as unknown as ChangeSetProposalInput),{code:'CHANGESET_CAPACITY_UNSUPPORTED'});
});
void test('public tool input cannot select internal capacity or arbitrary limits',()=>{
 let called=false;
 assert.throws(()=>changeCommands.execute('change.propose',batch(1),{changes:{propose(){called=true;throw Error('unexpected');}}} as never),{code:'CHANGESET_ARGUMENT_INVALID'});
 assert.equal(called,false);
});
