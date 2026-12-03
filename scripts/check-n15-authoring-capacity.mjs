import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,writeFileSync,readdirSync,statSync,existsSync} from 'node:fs';
import {resolve,join,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../studio/workspace/changesets/index.ts';
import {authoringCapacityWorkload} from './n15-authoring-capacity-workload.mjs';
const [attempt,sourceArg]=process.argv.slice(2);assert(attempt);
const out=resolve('artifacts/engine-product/N15/01-authoring-capacity',attempt);assert(!existsSync(out));mkdirSync(out,{recursive:true});
process.env.AIGAME_COMPUTE_SERVICE_DIRECTORY=join(out,'compute');
const source=resolve(sourceArg??'artifacts/engine-product/N14/07-offline-delivery/electron-OMyTMv/project'),root=join(out,'project');
cpSync(source,root,{recursive:true,filter:p=>!relative(source,p).split(sep).some(x=>['.git','.aigame','out','.ai','.codex','.agents'].includes(x))});
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const inventory=()=>Object.fromEntries(readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)).filter(p=>!relative(root,p).split(sep).includes('.aigame')).map(p=>[relative(root,p).replaceAll('\\','/'),sha(p)]));
const kernelCliPath=resolve('target/debug/kernelctl'+(process.platform==='win32'?'.exe':''));
let registry,changes;const open=()=>{registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath});changes=new StudioChangeSetService({projectRoot:root,kernelCliPath,registry,defaultCapacity:'changeset-capacity/2',defaultReviewProtocol:'changeset-review/2'});};open();
const before=inventory(),proposal=authoringCapacityWorkload(root),cases=[],measurements=[];
const put=(p,v)=>writeFileSync(join(out,p),JSON.stringify(v,null,2)+'\n');
async function measure(stage,run){const start=performance.now();const result=await run();measurements.push({stage,elapsedMs:performance.now()-start,parentProcessPeakRssKiB:process.resourceUsage().maxRSS});put('measurements.json',measurements);return result;}
try{
 const pending=await measure('prepare',()=>changes.propose(proposal));assert.equal(pending.capacity,'changeset-capacity/2');assert.equal(pending.operations.length,64);assert.equal(pending.files.length,32);assert.deepEqual(inventory(),before);put('proposal.json',pending);
 cases.push('ordinary-background-prepare-64-operations-32-files-no-source-mutation');
 const record=join(root,'.aigame/local/changes',pending.id.replace(':','_')+'.json'),bytes=readFileSync(record);
 try{const changed=JSON.parse(bytes);changed.capacity='unknown';writeFileSync(record,JSON.stringify(changed));assert.throws(()=>changes.read(pending.id),{code:'CHANGESET_CAPACITY_UNSUPPORTED'});}finally{writeFileSync(record,bytes);}
 try{const changed=JSON.parse(bytes);changed.summary+=' tampered';writeFileSync(record,JSON.stringify(changed));assert.throws(()=>changes.read(pending.id),{code:'CHANGESET_PROPOSAL_CHANGED'});}finally{writeFileSync(record,bytes);}
 try{const changed=JSON.parse(bytes);delete changed.capacity;writeFileSync(record,JSON.stringify(changed));assert.throws(()=>changes.read(pending.id),{code:'CHANGESET_PROPOSAL_CHANGED'});}finally{writeFileSync(record,bytes);}
 assert.throws(()=>changes.apply(pending.id),{code:'CHANGESET_APPROVAL_REQUIRED'});cases.push('pending-capacity-identity-and-approval-required');
 const original=readFileSync(join(root,'ui/main.json'),'utf8');registry.execute('project.file.write',{path:'ui/main.json',content:original+'\n',baseHash:sha(join(root,'ui/main.json'))});
 await assert.rejects(()=>changes.approveAsync(pending.id),{code:'CHANGESET_BASE_CHANGED'});registry.execute('history.undo');assert.deepEqual(inventory(),before);cases.push('source-conflict-rejected-before-approval-and-original-restored');
 await measure('approval',()=>changes.approveAsync(pending.id));
 const approvedBytes=readFileSync(record);
 try{const changed=JSON.parse(approvedBytes);delete changed.capacity;writeFileSync(record,JSON.stringify(changed));assert.throws(()=>changes.apply(pending.id),{code:'CHANGESET_APPROVAL_HASH_MISMATCH'});assert.deepEqual(inventory(),before);}finally{writeFileSync(record,approvedBytes);}
 cases.push('capacity-removal-cannot-reuse-approval');
 const applied=await measure('apply',()=>changes.apply(pending.id));assert.equal(applied.status,'applied');assert(applied.transactionId);const after=inventory();
 for(const f of applied.files)assert.equal(after[f.path],f.afterHash);assert.equal(applied.selectedOperationIds.length,64);put('applied.json',applied);cases.push('one-approved-transaction-all-files-exact');
 registry.dispose();open();assert.equal(changes.read(pending.id).status,'applied');assert.deepEqual(inventory(),after);cases.push('reopened-transaction-receipt');
 const inverse=await measure('inverse-prepare',()=>changes.proposeRollback({id:pending.id,expectedProposalHash:pending.proposalHash,summary:'Undo complete chapter'}));assert.equal(inverse.capacity,pending.capacity);await measure('inverse-approval',()=>changes.approveAsync(inverse.id));changes.apply(inverse.id);assert.deepEqual(inventory(),before);cases.push('single-inverse-restores-whole-source');
 const fresh=await measure('retry-prepare',()=>changes.propose(proposal));await measure('retry-approval',()=>changes.approveAsync(fresh.id));const final=changes.apply(fresh.id);assert.equal(final.status,'applied');
 const current=inventory(),catalog=JSON.parse(readFileSync(join(root,'scripts/scenes.json')));for(let i=1;i<=8;i++){assert(catalog.scenes[`chapter:room${i}`]);assert.equal(JSON.parse(readFileSync(join(root,`scenes/chapter-${i}.game.json`))).objects.filter(o=>o.id.startsWith('chapter:marker')).length,14);}
 cases.push('fresh-retry-complete-playable-rooms-and-shared-character-source');
 const report={status:'PASS',root,cases,operations:64,sourceFiles:32,inputBytes:Buffer.byteLength(JSON.stringify(proposal)),changedBytes:final.files.reduce((n,f)=>n+statSync(join(root,f.path)).size,0),measurements,sourceBefore:before,sourceAfter:current,proposalHash:final.proposalHash,transactionId:final.transactionId,scope:'Real asynchronous Host/worker preparation, approval and transaction. GUI, ordinary Player/Studio and child memory measurements recorded separately.'};put('result.json',report);console.log(JSON.stringify({out,status:report.status,cases:cases.length,measurements}));
}catch(error){put('failure.json',{error:String(error.stack),cases,measurements});throw error;}finally{registry.dispose();}
