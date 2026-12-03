import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,cpSync,readdirSync,writeFileSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {build} from 'esbuild';
import {NativeCompileCacheOwner} from '../../studio/runtime-host/native-compile-cache.ts';
import {startWindowsComputeGuard} from '../../studio/runtime-host/compute-process-guard.ts';
import {startChangeSetPreviewWorker} from '../../studio/workspace/changesets/preview-executor.ts';
import {hashFile,readJson} from './evidence.ts';
assert(process.versions.electron);
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath),seed=fixture.presets.find(p=>p.preset==='2d'),contract='docs/testing/R17-COMPILE-CACHE-RELEASE-PHASES-v1.json';
const base=resolve('artifacts/engine-functional/r17-compile-cache-release');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),root=join(out,'project'),storage=join(out,'service'),temp=join(out,'temp');mkdirSync(storage);mkdirSync(temp);cpSync(seed.root,root,{recursive:true});process.env.TEMP=process.env.TMP=process.env.TMPDIR=temp;
const walk=root=>readdirSync(root,{withFileTypes:true}).flatMap(d=>d.isDirectory()?walk(join(root,d.name)):[join(root,d.name)]),inventory=root=>Object.fromEntries(walk(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
const before=inventory(root);assert.deepEqual(before,inventory(seed.root));
const deps=await build({entryPoints:[process.argv[1],'studio/workspace/changesets/preview-worker.ts'],platform:'node',format:'esm',bundle:true,packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
const paths=[process.argv[1],process.execPath,fixturePath,contract,...Object.keys(deps.metafile.inputs),...walk(seed.root),...['game-runtime','kernelctl','ai-game-player','studio-compute-guard'].map(n=>resolve('target/debug',n+'.exe'))],bindings=Object.fromEntries([...new Set(paths)].map(p=>[p,hashFile(p)]));
const report={identity:'r17-compile-cache-release-phases/1',status:'RUNNING',versions:process.versions,bindings,root,rows:[],qualification:'NOT_RUN',formalAdmission:false};const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');save();
try{
 await startWindowsComputeGuard();const owner=await NativeCompileCacheOwner.open('private-r17-cache-release-'+out,storage);assert.equal(owner.snapshot().available,true);report.initialCache=owner.snapshot();
 for(let iteration=0;iteration<2;iteration++){
  const row={iteration,status:'STARTED',progress:[],releases:[]};report.rows.push(row);save();const start=performance.now();
  const port={lease(){const lease=owner.lease();assert(lease);return{directory:lease.directory,async release(){const record={startMs:performance.now()-start,before:owner.snapshot()};row.releases.push(record);try{await lease.release();record.status='SUCCEEDED';}catch(e){record.status='FAILED';throw e;}finally{record.endMs=performance.now()-start;record.durationMs=record.endMs-record.startMs;record.after=owner.snapshot();}}};}};
  const task=startChangeSetPreviewWorker({kind:'changeset-preview',projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe'),inspectorExecutable:resolve('target/debug/ai-game-player.exe'),requestId:'cache-release-'+iteration,proposal:{summary:'Neutral cache release attribution',operations:[fixture.inputs.find(p=>p.preset==='2d').cycles[0].operations[7]]}},{compileCache:port,costObservation:'preview-worker-cost/1',onProgress:phase=>row.progress.push({phase,ms:performance.now()-start})});
  const result=await task.result;row.resultMs=performance.now()-start;await task.closed;row.closedMs=performance.now()-start;row.worker=await task.workerCost;assert.equal(row.releases.length,1);assert.equal(row.releases[0].status,'SUCCEEDED');assert(row.resultMs>=row.releases[0].endMs);assert.equal(result.proposal.status,'awaitingApproval');assert.equal(result.proposal.approval,null);row.files=result.proposal.files;assert.equal(row.files.length,1);const expected=JSON.parse(row.files[0].beforeText);expected.objects.find(o=>o.id==='fixture:audio').components.find(c=>c.id==='fixture:audio-bus').data.volume=.75;assert.deepEqual(JSON.parse(row.files[0].afterText),expected);assert.deepEqual(inventory(root),before);assert.deepEqual(readdirSync(temp),[]);row.status='PASS';save();
 }
 assert.deepEqual(report.rows[0].files,report.rows[1].files);report.finalCache=owner.snapshot();report.cacheFiles=inventory(storage);assert.deepEqual(inventory(seed.root),before);for(const[p,h]of Object.entries(bindings))assert.equal(hashFile(p),h,p);report.status='SCOPED_CACHE_RELEASE_PHASES_COLLECTED';
}catch(e){report.status='FAIL';report.error=String(e.stack??e);process.exitCode=1;}finally{save();}
console.log(JSON.stringify({result:join(out,'result.json'),status:report.status,rows:report.rows.map(r=>({iteration:r.iteration,resultMs:r.resultMs,releases:r.releases}))}));
