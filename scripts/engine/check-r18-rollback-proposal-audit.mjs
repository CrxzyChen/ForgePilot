import assert from 'node:assert/strict';
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {mock} from 'node:test';
import {build} from 'esbuild';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../../studio/workspace/changesets/index.ts';
import {ProjectError} from '../../studio/contracts/project.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const contract='docs/design/R18-ROLLBACK-PROPOSAL-AUDIT-v1.json';
const seedPath='artifacts/engine-functional/r18-mcp-authoring-recovery/run-AI8VmS/3d-addressed-inverse-conflict-observations.json',seed=readJson(seedPath);
assert.equal(seed.status,'PASS');const applied=seed.applied[0];
const originalRecord=join(seed.root,'.aigame/local/changes',applied.id.replace(':','_')+'.json');
const base=resolve('artifacts/engine-functional/r18-rollback-proposal-audit'),out=mkdtempSync(join(base,'controls-')),artifacts=[];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=[process.argv[1],contract,seedPath,originalRecord,...Object.keys(deps.metafile.inputs),...Object.keys(seed.finalSource).map(p=>join(seed.root,p))];
await runEngineGate('R18','r18-engine-qualification/1','rollback-proposal-audit-controls','CONTROLLED_REJECTION_IDENTITY_AND_AUDIT_PRIVACY_NOT_REAL_WORKER',[
 'bound-conflict','target-removed','foreign-requested-hash','unrelated-error',
].map(mode=>({id:mode,async run(){
 const root=join(out,mode);mkdirSync(root);
 for(const[p,h]of Object.entries(seed.finalSource)){const from=join(seed.root,p);assert.equal(hashFile(from),h);mkdirSync(dirname(join(root,p)),{recursive:true});copyFileSync(from,join(root,p));}
 const recordPath=join(root,'.aigame/local/changes',applied.id.replace(':','_')+'.json');
 if(mode!=='target-removed'){mkdirSync(dirname(recordPath),{recursive:true});copyFileSync(originalRecord,recordPath);}
 const beforeRecord=existsSync(recordPath)?hashFile(recordPath):null;
 const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
 const changes=new StudioChangeSetService({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),registry});
 const error=new ProjectError(mode==='unrelated-error'?'CHANGESET_ARGUMENT_INVALID':'CHANGESET_ROLLBACK_CONFLICT','Private submitted text must never enter audit.',{path:'private/path',body:'secret-preview-body'});
 const fault=mock.method(changes,'prepareProposalAsync',async()=>{throw error;});
 try{
  await assert.rejects(changes.proposeRollback({id:applied.id,expectedProposalHash:mode==='foreign-requested-hash'?'0'.repeat(64):applied.proposalHash,summary:'private-summary'}),e=>e===error);
  assert.equal(existsSync(recordPath)?hashFile(recordPath):null,beforeRecord);
  for(const[p,h]of Object.entries(seed.finalSource))assert.equal(hashFile(join(root,p)),h);
  const auditPath=join(root,'.aigame/audit.jsonl'),text=existsSync(auditPath)?readFileSync(auditPath,'utf8'):'',events=text.split('\n').filter(Boolean).map(JSON.parse);
  assert.equal(events.length,mode==='bound-conflict'?1:0);
  if(events.length){const e=events[0];assert.equal(e.action,'changeset.rollback-proposal-validation');assert.equal(e.status,'rejected');assert.equal(e.changeId,applied.id);assert.equal(e.proposalHash,applied.proposalHash);assert.equal(e.errorCode,'CHANGESET_ROLLBACK_CONFLICT');for(const value of['Private submitted text','private/path','secret-preview-body','private-summary'])assert(!text.includes(value));artifacts.push(auditPath);}
  const path=join(out,mode+'.json');writeFileSync(path,JSON.stringify({mode,errorIdentityPreserved:true,sourceAndRecordPreserved:true,events},null,2)+'\n');artifacts.push(path);
  return{errorIdentityPreserved:true,sourceAndRecordPreserved:true,auditEvents:events.length};
 }finally{fault.mock.restore();registry.dispose();}
}})),inputs,()=>artifacts);
