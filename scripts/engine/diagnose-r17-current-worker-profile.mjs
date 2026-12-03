import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const preparedPath=process.argv[2];assert(preparedPath);
const prepared=readJson(preparedPath),contractPath='docs/testing/R17-CURRENT-WORKER-PROFILE-v1.json',contract=readJson(contractPath);
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath);
const replayContractPath='docs/testing/R17-WORKBENCH-LOCK-FAILURE-REPLAY-v1.json',replayContract=readJson(replayContractPath);
const replayPath='artifacts/engine-functional/r17-workbench-lock-failure-replay/diagnostic-v71VlL/result.json',replay=readJson(replayPath);
const failed=readJson(replayContract.failedCell.path),failedRoot=resolve(replayContract.sourceRoot),retained=replay.retainedProject;
const inventory=root=>Object.fromEntries(walk(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
assert.deepEqual(inventory(failedRoot),retained);
const bindings={...prepared.sources,...prepared.copied,...prepared.hashes};
for(const p of [preparedPath,contractPath,fixturePath,replayContractPath,replayPath,replayContract.failedCell.path,process.argv[1],process.execPath,prepared.runtimeExecutable,'scripts/engine/evidence.ts','scripts/r10/architecture-inventory.ts'])bindings[p]=hashFile(p);
for(const[p,h]of Object.entries(retained))bindings[join(failedRoot,p)]=h;
for(const seed of fixture.presets)for(const[p,h]of Object.entries(seed.sourceHashes))bindings[join(seed.root,p)]=h;
for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-current-worker-profile');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const env={SystemRoot:process.env.SystemRoot,WINDIR:process.env.WINDIR,NODE_ENV:'production',ELECTRON_RUN_AS_NODE:'1'};
const runtime=spawnSync(prepared.runtimeExecutable,['-p','JSON.stringify(process.versions)'],{windowsHide:true,env,encoding:'utf8',timeout:10000});
writeFileSync(join(out,'runtime.json'),JSON.stringify({status:runtime.status,stdout:runtime.stdout,stderr:runtime.stderr},null,2));assert.equal(runtime.status,0,runtime.stderr);const versions=JSON.parse(runtime.stdout.trim());assert(versions.electron&&versions.node);
assert.equal(resolve(process.execPath).toLowerCase(),resolve(prepared.runtimeExecutable).toLowerCase(),'Run this actor with prepared.runtimeExecutable and ELECTRON_RUN_AS_NODE=1; advanced IPC requires the same runtime.');
assert.equal(process.versions.v8,versions.v8);
const worker=join(prepared.applicationRoot,'dist/electron/changeset-preview-worker/worker.js');
const jobs=contract.cases.flatMap(id=>contract.modes.map(mode=>({id,mode})));
const rows=[],report={identity:contract.identity,status:'RUNNING',prepared:preparedPath,contract:contractPath,versions,worker,bindings,cases:rows,qualification:'NOT_RUN',formalAdmission:false};
const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2));save();
for(const job of jobs){
 const dir=join(out,job.id,job.mode),root=join(dir,'project'),scratch=join(dir,'scratch'),profileDir=join(dir,'profile');mkdirSync(dir,{recursive:true});mkdirSync(scratch);mkdirSync(profileDir);
 const seed=fixture.presets.find(p=>p.preset===(job.id.startsWith('2d')?'2d':'mixed')),sourceRoot=job.id.includes('failed-prefix')?failedRoot:seed.root;cpSync(sourceRoot,root,{recursive:true});const before=inventory(root);assert.deepEqual(before,job.id.includes('failed-prefix')?retained:inventory(seed.root));
 const proposal=job.id.includes('failed-prefix')?failed.actions.at(-1).spec.input:{summary:'Neutral worker profile '+job.id,operations:[structuredClone(fixture.inputs.find(p=>p.preset===seed.preset).cycles[job.id.startsWith('2d')?0:1].operations[7])]};
 const requestId='profile-'+job.id,profiled=job.mode==='v8-profile',timeline=[],messages=[],row={...job,status:'RUNNING',requestId,proposal,root,sourceFiles:Object.keys(before).length,timeline,messages};rows.push(row);save();
 let stderr='',forcedReason=null,child,code=null,signal=null;
 try{
  const start=performance.now();child=spawn(prepared.runtimeExecutable,['--max-old-space-size=512',...(profiled?['--cpu-prof',`--cpu-prof-dir=${profileDir}`]:[]),worker],{windowsHide:true,serialization:'advanced',stdio:['ignore','ignore','pipe','ipc'],env});
  row.pid=child.pid;timeline.push({phase:'spawn-request',ms:performance.now()-start});
  child.stderr.on('data',b=>{stderr+=b;if(Buffer.byteLength(stderr)>16384){forcedReason='diagnostic-output-limit';child.kill();}});
  child.on('message',m=>{if(!m||typeof m!=='object'||!['result','progress','error'].includes(m.type)){forcedReason='protocol';child.kill();return;}messages.push(m);timeline.push({phase:m.type==='progress'?m.phase:m.type,ms:performance.now()-start});save();});
  const closed=new Promise((yes,no)=>{child.once('error',no);child.once('close',(c,s)=>{code=c;signal=s;timeline.push({phase:'close',ms:performance.now()-start});yes();});});
  child.send({kind:'changeset-preview',projectRoot:root,kernelCliPath:join(prepared.applicationRoot,'target/debug/kernelctl.exe'),inspectorExecutable:join(prepared.applicationRoot,'target/debug/ai-game-player.exe'),requestId,previewDirectory:scratch,proposal});
  const timer=setTimeout(()=>{forcedReason='deadline';child.kill();},contract.deadlineMs);try{await closed;}finally{clearTimeout(timer);}
  assert.equal(forcedReason,null);assert.equal(code,0,stderr);assert.equal(messages.filter(m=>m.type==='result').length,1);assert(!messages.some(m=>m.type==='error'));
  const value=messages.find(m=>m.type==='result').result;assert.equal(value.kind,'changeset-preview');assert.equal(value.requestId,requestId);assert.equal(value.proposal.status,'awaitingApproval');assert.equal(value.proposal.approval,null);assert.equal(value.proposal.files.length,1);
  const f=value.proposal.files[0];assert.equal(f.path,'scenes/main.game.json');const initial=JSON.parse(f.beforeText),after=JSON.parse(f.afterText),expected=structuredClone(initial);expected.objects.find(o=>o.id==='fixture:audio').components.find(c=>c.id==='fixture:audio-bus').data.volume=proposal.operations[0].input.data.volume;assert.deepEqual(after,expected);assert.equal(f.beforeHash,hashFile(join(root,f.path)));
  assert.deepEqual(inventory(root),before);assert.deepEqual(readdirSync(scratch),[]);row.sourceUnchanged=true;row.scratchCleaned=true;
  const profiles=readdirSync(profileDir).filter(n=>n.endsWith('.cpuprofile'));assert.equal(profiles.length,profiled?1:0);
  if(profiled){const p=join(profileDir,profiles[0]),v=readJson(p);assert(v.samples.length>0);assert.equal(v.samples.length,v.timeDeltas.length);const nodes=new Map(v.nodes.map(n=>[n.id,n])),weights=new Map();for(let i=0;i<v.samples.length;i++){assert(nodes.has(v.samples[i]));assert(Number.isFinite(v.timeDeltas[i])&&v.timeDeltas[i]>=0);weights.set(v.samples[i],(weights.get(v.samples[i])??0)+v.timeDeltas[i]);}row.profile={path:p,sha256:hashFile(p),samples:v.samples.length,meaning:'V8 sampled intervals, not OS CPU time or exclusive wall duration',topSelfIntervals:[...weights].sort((a,b)=>b[1]-a[1]).slice(0,30).map(([id,us])=>({...nodes.get(id).callFrame,sampledIntervalMs:us/1000}))};}
  row.status='PASS';
 }catch(e){row.status='FAIL';row.error=String(e.stack??e);if(child&&code===null&&signal===null){child.kill();await new Promise(r=>child.once('close',r));}}
 finally{row.exit={code,signal,forcedReason};writeFileSync(join(dir,'stderr.log'),stderr);row.sourceAfter=inventory(root);save();}
}
report.pairs=contract.cases.map(id=>{const pair=rows.filter(r=>r.id===id),ok=pair.every(r=>r.status==='PASS');if(ok)assert.deepEqual(pair[0].messages.find(m=>m.type==='result').result.proposal.files,pair[1].messages.find(m=>m.type==='result').result.proposal.files);return{id,complete:ok,proposalFilesEqual:ok};});
assert.deepEqual(inventory(failedRoot),retained);report.changedInputs=Object.entries(bindings).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);
report.status=rows.every(r=>r.status==='PASS')&&!report.changedInputs.length?'SCOPED_DIAGNOSTIC_COLLECTED':'FAIL';report.artifacts=Object.fromEntries(walk(out).filter(p=>resolve(p)!==resolve(join(out,'result.json'))).map(p=>[p,hashFile(p)]));save();
console.log(JSON.stringify({result:join(out,'result.json'),status:report.status,cases:rows.map(r=>({id:r.id,mode:r.mode,status:r.status,timeline:r.timeline})),versions}));process.exitCode=report.status==='FAIL'?1:0;
