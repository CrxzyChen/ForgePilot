import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import fs, { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { WorkspaceTransactions } from '../../studio/workspace/transactions/index.ts';
import { StudioCommandRegistry } from '../../studio/workspace/studio-command-registry.ts';
import { ProjectManager } from '../../studio/project/project-manager.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';

const fixturePath=process.argv[2];assert(fixturePath);const fixture=readJson<any>(fixturePath);assert.equal(fixture.version,'r17-neutral-authoring-source/4');
const base=resolve('artifacts/engine-functional/r17-source-recovery');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,outdir:join(out,'unused'),metafile:true,logLevel:'silent'});
const rows:any[]=[];
async function lockAfterReplacement(first: string, second: string, evidencePrefix: string) {
 const trigger = evidencePrefix + '.trigger', receipt = evidencePrefix + '.json';
 const child = spawn('python', ['-X', 'utf8', 'scripts/engine/r17-owned-file-lock.py', second, trigger, receipt], {
  windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
 });
 let stderr = '';
 child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString()).slice(-16384); });
 const closed = new Promise<number | null>(resolve => child.once('close', resolve));
 const lines = createInterface({input: child.stdout});
 const timer = setTimeout(() => child.kill(), 10000);
 try {
  const waiting = await new Promise<string>((resolve, reject) => {
   lines.once('line', resolve);
   child.once('error', reject);
   child.once('close', () => reject(new Error('Owned lock helper stopped: ' + stderr)));
  });
  assert.deepEqual(JSON.parse(waiting), {waiting: true, pid: child.pid});
 } catch (error) {
  child.kill(); await closed; lines.close(); throw error;
 } finally { clearTimeout(timer); }
 const rename = fs.renameSync;
 type LockReceipt = { ready: boolean; pid: number; path: string };
 let ready: LockReceipt | undefined;
 return {
  get ready() { return ready; },
  commit(action: () => void) {
   // Let source validation and the first actual replacement finish. Only the
   // second canonical file and recovery's subsequent read contend with the OS lock.
   fs.renameSync = (from, to) => {
    rename(from, to);
    if (to !== first || ready) return;
    writeFileSync(trigger, first, { flag: 'wx' });
    const deadline = performance.now() + 10000;
    const wait = new Int32Array(new SharedArrayBuffer(4));
    while (!existsSync(receipt)) {
     if (performance.now() >= deadline) throw Error('Second source lock receipt timed out');
     Atomics.wait(wait, 0, 0, 10);
    }
    ready = readJson<LockReceipt>(receipt);
    assert(ready.ready && ready.pid === child.pid && ready.path === second);
   };
   syncBuiltinESMExports();
   try { action(); }
   finally { fs.renameSync = rename; syncBuiltinESMExports(); }
  },
  async release() {
   child.stdin.end(JSON.stringify({command:'release'}) + '\n');
   const timer = setTimeout(() => child.kill(), 5000);
   try { assert.equal(await closed, 0, stderr); }
   finally { clearTimeout(timer); lines.close(); }
  },
  async stop() { if (child.exitCode === null) child.kill(); await closed; lines.close(); },
 };
}

await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-source-recovery','CURRENT_SOURCE_TRANSACTION_RECOVERY_ONLY_NOT_SOLVER_IO_OR_FULL_ROUND_ACCEPTANCE',[
 {id:'P88-01-C3/partial-commit-recovery-and-external-conflict',async run(){
  for(const seed of fixture.presets)for(const conflict of [false,true]){
   const root=join(out,seed.preset,conflict?'conflict':'recover');cpSync(seed.root,root,{recursive:true});
   const first='docs/recovery-first.txt',second='docs/recovery-second.txt';writeFileSync(join(root,first),'before first\n');writeFileSync(join(root,second),'before second\n');
   const transactions=new WorkspaceTransactions(root,()=>{}),held=await lockAfterReplacement(join(root, first), join(root, second), root + '-second-file-lock');let released=false;
   try{
    let failure:any;try{held.commit(() => transactions.commit('Owned partial-failure fixture',[{path:first,content:'before first\n'},{path:second,content:'before second\n'}],[{path:first,content:'after first\n'},{path:second,content:'after second\n'}]));}catch(e:any){failure={code:e.code,message:e.message,details:e.details};}
    assert(held.ready?.ready, 'Second source must be locked after the first source replacement');
    assert(failure,'File-sharing fault must fail the actual atomic replacement');const pending=join(root,'.aigame/local/pending-workspace-transaction.json');assert(existsSync(pending));assert.equal(readFileSync(join(root,first),'utf8'),'after first\n');
    await held.release();released=true;assert.equal(readFileSync(join(root,second),'utf8'),'before second\n');const record=readFileSync(pending,'utf8');
    if(conflict){writeFileSync(join(root,second),'external edit\n');const before=workspaceFingerprint(root);assert.throws(()=>new WorkspaceTransactions(root,()=>{}),(e:any)=>e.code==='WORKSPACE_RECOVERY_CONFLICT');assert.equal(workspaceFingerprint(root),before);assert.equal(readFileSync(pending,'utf8'),record);rows.push({preset:seed.preset,mode:'external-conflict',root,fault:held.ready,failure,sourceWritesAfterConflict:0,pendingPreserved:true});}
    else{new WorkspaceTransactions(root,()=>{});assert.equal(readFileSync(join(root,first),'utf8'),'before first\n');assert.equal(readFileSync(join(root,second),'utf8'),'before second\n');assert(!existsSync(pending));rows.push({preset:seed.preset,mode:'recovered',root,fault:held.ready,failure,exactOwnedBytesRestored:true});}
   }finally{if(!released)await held.stop();}
  }
  return{actualPartialFailures:6,recovered:3,externalConflicts:3,scope:'Owned source only; no solver/device/external-I/O rollback assertion'};
 }},
 {id:'P88-01-C3/project-switch-reopen-and-fresh-initialization',run(){
  mkdirSync(join(out,'fresh'),{recursive:true});
  const manager=new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(out,'manager'),engineVersion:'0.4.0-preview.1'});
  try{for(const seed of fixture.presets){
    const root=join(out,seed.preset,'reopen');cpSync(seed.root,root,{recursive:true});const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
    try{const before=readFileSync(join(root,'AGENTS.md'));const local=before.toString('utf8')+'\nLocal owner rule: retain neutral source boundaries.\n';registry.execute('project.file.write',{path:'AGENTS.md',baseHash:hashFile(join(root,'AGENTS.md')),content:local});manager.openProject(root);manager.closeProject();manager.openProject(root);manager.closeProject();assert.equal(readFileSync(join(root,'AGENTS.md'),'utf8'),local);
      const fresh=manager.createProject({parentDirectory:join(out,'fresh'),directoryName:seed.preset,name:'Neutral fresh '+seed.preset,preset:seed.preset==='2d'?'empty-2d':seed.preset==='3d'?'empty-3d':'empty',initializeGit:false});manager.closeProject();assert.equal(hashFile(join(fresh.root,'scripts/game-sdk.d.ts')),hashFile('sdk/game-sdk/game-sdk.d.ts'));assert(existsSync(join(fresh.root,'.agents')));assert.equal(readFileSync(join(root,'AGENTS.md'),'utf8'),local);rows.push({preset:seed.preset,reopenedRoot:root,freshRoot:fresh.root,localRulePreserved:true,currentSdkInstalled:true});
    }finally{registry.dispose();}
  }}finally{manager.closeProject();}return{projectSwitches:3,reopens:3,freshInitializations:3,localRulesPreserved:true};
 }},
],[fixturePath,process.argv[1]!,'scripts/engine/r17-owned-file-lock.py',...Object.keys(deps.metafile!.inputs),'target/debug/kernelctl.exe',...fixture.presets.flatMap((s:any)=>Object.keys(s.sourceHashes).map(p=>join(s.root,p)))],()=>{const p=join(out,'observations.json');writeFileSync(p,JSON.stringify(rows,null,2)+'\n');return[p];});
