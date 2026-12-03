import assert from 'node:assert/strict';
import fs from 'node:fs';
import {join,resolve,dirname,relative} from 'node:path';
import {execFileSync} from 'node:child_process';
import {syncBuiltinESMExports} from 'node:module';
import {StudioCommandRegistry} from '../../studio/workspace/studio-command-registry.ts';
import {executeWorkspaceCommand} from '../../studio/electron/workspace-command-bridge.ts';
import {WorkspaceCommandCostObserver} from '../../studio/workspace/workspace-command-cost.ts';
import {r17Operations} from './r17-authoring-fixture-v5.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {hashFile,readJson} from './evidence.ts';
const stage=process.argv[2];assert(['baseline','candidate'].includes(stage));
const base=resolve('artifacts/engine-functional/r17-history-snapshot-work'),out=fs.mkdtempSync(join(base,stage+'-'));
const profilePath='docs/testing/R17-HISTORY-SNAPSHOT-WORK-v1.json',fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath),historyResult=readJson('artifacts/engine-functional/r17-workbench-long-session-repaired/diagnostic-erBZ0g/result.json'),historyRoot=join(dirname(historyResult.cells[0].result),'project');
const inputs=[process.argv[1],profilePath,fixturePath,'studio/electron/workspace-command-bridge.ts','studio/workspace/studio-command-registry.ts','studio/workspace/workspace-command-cost.ts','studio/workspace/workspace-types.ts','scripts/engine/r17-authoring-fixture-v5.ts','scripts/r10/architecture-inventory.ts','scripts/engine/evidence.ts',process.execPath],bindings=Object.fromEntries(inputs.map(p=>[p,hashFile(p)])),sources={};
for(const p of inputs.filter(p=>/\.(mjs|ts|json)$/u.test(p))){const target=join(out,'sources',relative(process.cwd(),resolve(p)));fs.mkdirSync(dirname(target),{recursive:true});fs.copyFileSync(p,target);sources[p]={path:target,sha256:hashFile(target)};}
const report={identity:'r17-history-snapshot-work/1',stage,status:'RUNNING',versions:process.versions,bindings,sources,cases:[],targetFailures:[],qualification:'NOT_RUN',formalAdmission:false};
const put=()=>fs.writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');put();console.log(JSON.stringify({out}));
for(const[preset,historySize]of [['2d',0],['3d',0],['mixed',0],['mixed',864]]){
 const root=join(out,preset+'-'+historySize),seed=fixture.presets.find(p=>p.preset===preset),sourceRoot=historySize?historyRoot:seed.root,sourcePaths=historySize?walk(sourceRoot):Object.keys(seed.sourceHashes).map(p=>join(sourceRoot,p));
 for(const p of sourcePaths){const target=join(root,relative(sourceRoot,p));fs.mkdirSync(dirname(target),{recursive:true});fs.copyFileSync(p,target);}
 const files=()=>Object.fromEntries(walk(root).map(p=>relative(root,p).replaceAll('\\','/')).filter(p=>!p.startsWith('.aigame/')&&!p.startsWith('.git/')).map(p=>[p,hashFile(join(root,p))]));
 const git=args=>execFileSync('git',['-C',root,...args],{windowsHide:true,encoding:'utf8',stdio:['ignore','pipe','pipe']});git(['init','--quiet']);git(['config','core.autocrlf','false']);git(['add','scenes/main.game.json']);git(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','--quiet','-m','fixture']);
 const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),worldRuntimePath:resolve('target/debug/game-runtime.exe'),playerExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
 const entry={preset,historySize,status:'RUNNING',root,commands:[]};report.cases.push(entry);
 try{
  const before=files(),op=r17Operations(root,preset,0)[1];registry.execute(op.command,op.input);const applied=files();assert.notDeepEqual(before,applied);
  for(const command of ['history.undo','history.redo']){
   const expected=command==='history.undo'?before:applied,nativeSnapshot=registry.snapshot.bind(registry),nativeRead=fs.readFileSync;let snapshotCalls=0,proposalReads=0;
   registry.snapshot=()=>{snapshotCalls++;return nativeSnapshot();};fs.readFileSync=function(p,...args){if(String(p).startsWith(join(root,'.aigame/local/changes'))&&String(p).endsWith('.json'))proposalReads++;return nativeRead(p,...args);};syncBuiltinESMExports();
   let result;const observer=new WorkspaceCommandCostObserver('workspace-command-cost/3');
   try{result=await observer.run(command,()=>executeWorkspaceCommand(registry,command,{},()=>true));}finally{registry.snapshot=nativeSnapshot;fs.readFileSync=nativeRead;syncBuiltinESMExports();}
   assert.equal(result.command,command);assert.equal(result.changed,true);assert.deepEqual(files(),expected);assert.deepEqual(result.snapshot,await registry.querySnapshot());
   const status=result.snapshot.files.find(f=>f.path==='scenes/main.game.json').gitStatus;assert.equal(status,command==='history.undo'?'clean':'modified');
   const work={command,snapshotCalls,proposalReads,historySize,target:snapshotCalls===1&&proposalReads===historySize?'PASS':'FAIL',freshGitStatus:status,sourceMatches:true,finalSnapshotMatches:true,phases:observer.snapshot()};entry.commands.push(work);if(work.target==='FAIL')report.targetFailures.push({preset,historySize,command,snapshotCalls,proposalReads});
  }
  registry.execute('history.undo',{});assert.deepEqual(files(),before);entry.status='PASS';
 }catch(error){entry.status='FAIL';entry.error=String(error.stack??error);}finally{registry.dispose();put();}
}
report.changedInputs=Object.entries(bindings).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);report.status=report.cases.some(c=>c.status!=='PASS')||report.changedInputs.length?'FAIL':report.targetFailures.length?'BASELINE_WORK_TARGET_FAILED':'SCOPED_HISTORY_SNAPSHOT_WORK_PASSED';put();console.log(JSON.stringify({result:join(out,'result.json'),status:report.status,semanticCases:report.cases.filter(c=>c.status==='PASS').length,targetFailures:report.targetFailures}));process.exitCode=report.status==='SCOPED_HISTORY_SNAPSHOT_WORK_PASSED'?0:1;
