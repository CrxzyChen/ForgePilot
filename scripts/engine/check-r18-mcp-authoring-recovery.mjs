import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {WORKSPACE_FINGERPRINT_EXCLUDED} from '../../studio/workspace/workspace-fingerprint.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const profilePath=process.argv[2]??'docs/testing/R18-MCP-AUTHORING-RECOVERY-v3.json',profile=readJson(profilePath);
for(const r of [profile.sourceJourney,profile.preparedDelivery,profile.observerAdapter])assert.equal(hashFile(r.path),r.sha256);
const prepared=readJson(profile.preparedDelivery.path);
for(const[p,h]of Object.entries({...prepared.sources,...prepared.copied,...prepared.hashes}))assert.equal(hashFile(p),h,p);
const {envelopeClient}=await import(pathToFileURL(profile.observerAdapter.path).href);
const base=resolve('artifacts/engine-functional/r18-mcp-authoring-recovery');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'run-')),artifacts=[],inputs=[process.argv[1],profilePath,profile.sourceJourney.path,profile.preparedDelivery.path,profile.observerAdapter.path,...Object.keys(prepared.sources),...Object.keys(prepared.hashes)];
const sha=v=>createHash('sha256').update(v).digest('hex');
const source=root=>{const result={};function walk(dir){for(const e of readdirSync(dir,{withFileTypes:true})){if(e.isDirectory()&&WORKSPACE_FINGERPRINT_EXCLUDED.has(e.name))continue;const p=join(dir,e.name);if(e.isDirectory())walk(p);else result[relative(root,p).replaceAll('\\','/')]=hashFile(p);}}walk(root);return result;};
const audit=root=>existsSync(join(root,'.aigame/audit.jsonl'))?readFileSync(join(root,'.aigame/audit.jsonl'),'utf8').split('\n').filter(Boolean).map(JSON.parse):[];
const put=(name,value)=>{const p=join(out,name+'.json');writeFileSync(p,JSON.stringify(value,null,2)+'\n');artifacts.push(p);return p;};
const seeds=readJson(profile.sourceJourney.path);
for(const seed of seeds){assert.equal(seed.status,'PASS');for(const[p,h]of Object.entries(seed.completedSource)){assert.equal(hashFile(join(seed.root,p)),h);inputs.push(join(seed.root,p));}}
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const cases=seeds.flatMap(seed=>profile.modes.map(mode=>({id:`${seed.id}/${mode}`,async run(){
 const label=seed.id+'-'+mode,root=join(out,label);mkdirSync(root);
 for(const p of Object.keys(seed.completedSource)){mkdirSync(dirname(join(root,p)),{recursive:true});copyFileSync(join(seed.root,p),join(root,p));}
 const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:join(prepared.applicationRoot,'bin/kernelctl.exe')});
 const raw={preset:seed.id,mode,root,status:'FAIL',requests:[],reviews:[],applied:[],rejections:[],before:source(root)};let seq=0,foreign,foreignSeq=0,reviewNo=0;
 const transcript=join(out,label+'-mcp.jsonl');artifacts.push(transcript,transcript+'-launch.json');
 const client=envelopeClient(root,transcript,{...prepared,env:{...prepared.env,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,label+'-compute')}});
 const call=async(name,args={},code,other=false)=>{
  const reply=await(other?foreign:client).call(name,args,other?++foreignSeq:++seq),value=reply.result.structuredContent;
  raw.requests.push({name,id:other?foreignSeq:seq,foreign:other,error:!!reply.result.isError,code:value?.code??null,bytes:reply.bytes});
  assert.equal(!!reply.result.isError,!!code,JSON.stringify(value));
  if(code){assert.equal(value.code,code);raw.rejections.push({name,code,changeId:args.id,foreign:other});}
  return value;
 };
 const proposal=()=>call('change.propose',{summary:'Complete combined source '+mode,operations:[profile.operation]});
 const binding=p=>({id:p.id,proposalHash:p.proposalHash});
 const stored=p=>readFileSync(join(root,'.aigame/local/changes',p.id.replace(':','_')+'.json'));
 async function review(p){
  const m=(await call('change.review_open',binding(p))).delivery;let json='';
  for(let index=0;index<m.pageCount;index++){
   const page=await call('change.review_page',{...binding(p),session:m.session,index});
   assert.equal(page.offset,json.length);assert.equal(page.fragmentHash,sha(page.jsonFragment));assert.equal(page.snapshotHash,m.snapshotHash);json+=page.jsonFragment;
  }
  assert.equal(sha(json),m.snapshotHash);assert.equal(Buffer.byteLength(json),m.utf8Bytes);
  const snapshot=JSON.parse(json),change=structuredClone(snapshot.change??snapshot);
  for(const side of snapshot.omittedText??[]){const f=change.files.find(f=>f.path===side.path);assert(f);assert.equal(f[side.side+'Text'],null);assert.equal(f[side.side+'Hash'],side.fileHash);assert.equal(sha(side.text),side.fileHash);f[side.side+'Text']=side.text;}assert.equal(change.id,p.id);assert.equal(change.proposalHash,p.proposalHash);
  for(const f of change.files)for(const side of ['before','after'])assert.equal(f[side+'Text']===null?null:sha(f[side+'Text']),f[side+'Hash']);
  const receipt=await call('change.review_complete',{...binding(p),session:m.session,snapshotHash:m.snapshotHash});assert.equal(receipt.approvalGranted,false);
  const path=put(label+'-review-'+(++reviewNo),snapshot);raw.reviews.push({changeId:p.id,manifest:m,snapshotPath:path,receiptGrantedApproval:false});
  return{snapshot:change,session:m.session,proof:{reviewReceipt:receipt.receipt,reviewSnapshotHash:receipt.snapshotHash}};
 }
 async function rejectedApply(p,proof,code,other=false){
  const before=source(root),record=stored(p);await call('change.apply',{...binding(p),...proof},code,other);
  assert.deepEqual(source(root),before);assert(stored(p).equals(record));
  const event=audit(root).filter(e=>e.action==='changeset.apply-validation'&&e.changeId===p.id).at(-1);assert.equal(event.errorCode,code);assert.equal(event.status,'rejected');
 }
 async function apply(p,r){const value=await call('change.apply',{...binding(p),...r.proof});assert.equal(value.status,'applied');for(const f of r.snapshot.files)assert.equal(hashFile(join(root,f.path)),f.afterHash);raw.applied.push({id:p.id,proposalHash:p.proposalHash,transactionId:value.transactionId});return value;}
 async function inverse(p){const q=await call('change.propose_rollback',{id:p.id,expectedProposalHash:p.proposalHash,summary:'Reviewed owned source restoration'});const r=await review(q);await apply(q,r);return q;}
 const editHuman=()=>registry.execute(profile.operation.command,{...profile.operation.input,data:{volume:0.625}});
 try{
  if(mode==='review-isolation'){
   const p=await proposal();raw.rejectedProposal={...binding(p)};
   await rejectedApply(p,{},'CHANGESET_REVIEW_REQUIRED');
   const r=await review(p),foreignPath=join(out,label+'-foreign.jsonl');artifacts.push(foreignPath,foreignPath+'-launch.json');
   foreign=envelopeClient(root,foreignPath,{...prepared,env:{...prepared.env,AIGAME_COMPUTE_SERVICE_DIRECTORY:join(out,label+'-foreign-compute')}});
   await rejectedApply(p,r.proof,'REVIEW_DELIVERY_RECEIPT',true);await foreign.close();foreign=null;raw.foreignClosed=true;
   await call('change.review_cancel',{session:r.session});await rejectedApply(p,r.proof,'REVIEW_DELIVERY_RECEIPT');
   const fresh=await review(p);editHuman();raw.humanBoundary=source(root);await rejectedApply(p,fresh.proof,'CHANGESET_BASE_CHANGED');
   assert.equal(registry.execute('history.undo',{}).changed,true);assert.deepEqual(source(root),raw.before);
   const q=await proposal(),qr=await review(q);await apply(q,qr);await inverse(q);assert.deepEqual(source(root),raw.before);
   raw.pending=JSON.parse(stored(p));assert.equal(raw.pending.status,'awaitingApproval');assert.equal(raw.pending.approval,null);
  }else{
   const scene=join(root,'scenes/main.game.json'),original=readFileSync(scene);
   const p=await proposal(),r=await review(p);await apply(p,r);
   registry.execute('project.file.create',{path:'docs/r18-local-rule.txt',content:'Preserve this local rule during owned source inverse.\n'});
   const withRule={...raw.before,'docs/r18-local-rule.txt':hashFile(join(root,'docs/r18-local-rule.txt'))};raw.expectedFinal=withRule;
   await inverse(p);assert(readFileSync(scene).equals(original));assert.deepEqual(source(root),withRule);
   const q=await proposal(),qr=await review(q);await apply(q,qr);editHuman();raw.humanBoundary=source(root);
   const old=stored(q);await call('change.propose_rollback',{id:q.id,expectedProposalHash:q.proposalHash,summary:'Reject inverse over human edit'},'CHANGESET_ROLLBACK_CONFLICT');assert(stored(q).equals(old));assert.deepEqual(source(root),raw.humanBoundary);
   raw.rollbackRejectionAudit=audit(root).filter(e=>e.action==='changeset.rollback-proposal-validation'&&e.changeId===q.id);assert.equal(raw.rollbackRejectionAudit.length,1);assert.equal(raw.rollbackRejectionAudit[0].status,'rejected');assert.equal(raw.rollbackRejectionAudit[0].proposalHash,q.proposalHash);assert.equal(raw.rollbackRejectionAudit[0].errorCode,'CHANGESET_ROLLBACK_CONFLICT');
   assert.equal(registry.execute('history.undo',{}).changed,true);await inverse(q);assert(readFileSync(scene).equals(original));assert.deepEqual(source(root),withRule);
  }
  raw.finalSource=source(root);raw.audit=audit(root);
  for(const p of raw.applied){assert.equal(raw.audit.filter(e=>e.changeId===p.id&&e.action==='changeset.apply'&&e.status==='ok').length,1);const receiptDir=join(root,'.aigame/local/transaction-receipts');const matches=readdirSync(receiptDir).map(name=>join(receiptDir,name)).filter(path=>readJson(path).identity.id===p.transactionId);assert.equal(matches.length,1);const receipt=readJson(matches[0]);assert.equal(receipt.identity.ownerId,p.id);assert.equal(receipt.identity.purpose,'apply');artifacts.push(matches[0]);}
  artifacts.push(join(root,'.aigame/audit.jsonl'));
  await client.close();raw.closed=true;raw.status='PASS';
  return{reviews:raw.reviews.length,rejections:raw.rejections.length,appliedTransactions:raw.applied.length,sourceRecovered:true,scope:'FULL_SOURCE_MCP_REVIEW_AND_OWNED_INVERSE_NOT_SOLVER_OR_IO'};
 }catch(error){raw.error=String(error.stack??error);throw error;}
 finally{registry.dispose();if(foreign)await foreign.close();if(!raw.closed)await client.close();put(label+'-observations',raw);}
}})));
await runEngineGate('R18','r18-engine-qualification/1','P92-01-mcp-authoring-recovery','FULL_COMBINED_SOURCE_MCP_CONFLICT_REVIEW_AND_INVERSE_BASELINE',cases,[...inputs,...Object.keys(deps.metafile.inputs)],()=>artifacts);
