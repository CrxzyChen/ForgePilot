import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,writeFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,join,relative,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {StudioChangeSetService} from '../studio/workspace/changesets/index.ts';
import {authoringCapacityWorkload} from './n15-authoring-capacity-workload.mjs';
const out=resolve('artifacts/engine-product/N15/01-authoring-capacity/workload-before-02');mkdirSync(out,{recursive:true});
const source=resolve('artifacts/engine-product/N14/07-offline-delivery/electron-OMyTMv/project'),root=join(out,'project');
cpSync(source,root,{recursive:true,filter:p=>!relative(source,p).split(sep).some(x=>['.git','.aigame','out','.ai','.codex','.agents'].includes(x))});
const inventory=()=>Object.fromEntries(readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)).filter(p=>!relative(root,p).split(sep).includes('.aigame')).map(p=>[relative(root,p).replaceAll('\\','/'),createHash('sha256').update(readFileSync(p)).digest('hex')]));
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
const changes=new StudioChangeSetService({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),registry});
const proposal=authoringCapacityWorkload(root);writeFileSync(join(out,'proposal.json'),JSON.stringify(proposal,null,2));
const before=inventory(),failures=[];
try{
 for(const [name,input,expected]of [['chapter',proposal,'CHANGESET_OPERATION_BUDGET_EXCEEDED'],['eight-rooms',{summary:proposal.summary,operations:proposal.operations.filter(v=>v.command==='scene.duplicate')},'CHANGESET_FILE_BUDGET_EXCEEDED']]){
  let error;try{changes.prepareProposal(input);}catch(e){error=e;}
  assert.equal(error?.code,expected);assert.deepEqual(inventory(),before);failures.push({name,operations:input.operations.length,error:error.code,details:error.details});
 }
 const start=performance.now();
 for(const op of proposal.operations)registry.execute(op.command,op.input);
 const elapsedMs=performance.now()-start,after=inventory(),changed=Object.keys(after).filter(p=>before[p]!==after[p]);
 assert.equal(proposal.operations.length,64);assert.equal(changed.length,32);
 const report={status:'ACTUAL_COMMAND_WORKLOAD_VALID_ATOMIC_BATCH_BLOCKED',operations:proposal.operations.length,inputBytes:Buffer.byteLength(JSON.stringify(proposal)),sourceFilesChanged:changed.length,changedBytes:changed.reduce((n,p)=>n+statSync(join(root,p)).size,0),changed,failures,sourceFilesBefore:before,sourceFilesAfter:after,ordinarySemanticCommands:{elapsedMs,processPeakRssKiB:process.resourceUsage().maxRSS},scope:'Isolated copy of actual N14 authored full-character source; ordinary commands executed individually. Not approval/transaction or GUI acceptance; no frame-rate/device qualification.'};
 writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({...report,sourceFilesBefore:undefined,sourceFilesAfter:undefined,changed:undefined}));
}finally{registry.dispose();}
