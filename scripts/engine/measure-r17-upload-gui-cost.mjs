import assert from 'node:assert/strict';
import {spawn,execFileSync} from 'node:child_process';
import {copyFileSync,cpSync,existsSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {hashFile,readJson} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';
import {referenceMachine} from './reference-machine.ts';

assert(process.argv[2],'Pass a completed host verification.json; GUI actors must not overlap host collection');
const verifiedPath=resolve(process.argv[2]),verified=readJson(verifiedPath);
assert.equal(verified.identity,'r17-upload-host-cost-verification/1');assert.equal(verified.status,'SCOPED_COLLECTION_VERIFIED');assert.equal(verified.counts.verifiedCells,45);
for(const[p,h]of Object.entries(verified.hashes))assert.equal(hashFile(p),h,p);
assert.equal(hashFile(verified.matrix.path),verified.matrix.sha256);const hostMatrix=readJson(verified.matrix.path);assert.equal(hostMatrix.status,'PASS');assert.deepEqual(hostMatrix.changedInputs,[]);
const contractPath=resolve('docs/testing/R17-UPLOAD-GUI-COST-v2.json'),contract=readJson(contractPath),host=readJson(contract.hostContract),prepared=readJson(host.prepared);
assert.equal(hashFile(contract.hostContract),verified.contract.sha256);for(const[p,h]of Object.entries({...prepared.sources,...prepared.hashes,...prepared.copied}))assert.equal(hashFile(p),h,p);
const base=resolve('artifacts/engine-functional/r17-upload-gui-cost');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'matrix-'));
const python=JSON.parse(execFileSync('python',['-c','import sys,json;print(json.dumps({"executable":sys.executable,"version":sys.version}))'],{windowsHide:true,encoding:'utf8'}));python.sha256=hashFile(python.executable);
const fixturePaths=host.profiles.map(p=>resolve(readJson(p).fixture));for(const p of fixturePaths){assert(verified.hashes[p],p);assert.equal(hashFile(p),verified.hashes[p]);}
const probe=resolve('scripts/engine/r17-upload-gui-cost-probe.mjs'),inputs=[process.argv[1],probe,'scripts/engine/r17-upload-gui-process-observer.mjs','scripts/engine/r17-host-cpu-observer.py','scripts/engine/evidence.ts','scripts/r10/architecture-inventory.ts','scripts/engine/reference-machine.ts',contractPath,contract.policy,contract.hostContract,host.prepared,verifiedPath,process.execPath,python.executable,prepared.runtimeExecutable,...host.profiles,...fixturePaths];
const hashes=Object.fromEntries([...new Set(inputs)].map(p=>[resolve(p),hashFile(p)]));const write=(p,v)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n');
const sourceSnapshots={};for(const[p,h]of Object.entries(hashes)){const rel=relative(process.cwd(),p);if(rel.startsWith('..')||!/\.(mjs|ts|py|json)$/u.test(p))continue;const snapshot=join(out,'source-snapshots',rel);mkdirSync(dirname(snapshot),{recursive:true});copyFileSync(p,snapshot);assert.equal(hashFile(snapshot),h);sourceSnapshots[p]={path:snapshot,sha256:h};}
write(join(out,'preactor.json'),{actorsStarted:0,contract,hashes,sourceSnapshots,hostVerification:{path:verifiedPath,sha256:hashFile(verifiedPath)},prepared:{path:resolve(host.prepared),sha256:hashFile(host.prepared)},python,node:{executable:process.execPath,versions:process.versions,sha256:hashFile(process.execPath)},hardware:referenceMachine(),totalCells:15,qualification:'NOT_RUN'});
const matrix={identity:contract.identity,status:'RUNNING',cells:[],hashes,qualification:'NOT_RUN',formalAdmission:false};write(join(out,'result.json'),matrix);console.log(JSON.stringify({started:out,totalCells:15}));
outer:for(let repetition=1;repetition<=contract.repetitions;repetition++)for(const[index,profilePath]of host.profiles.entries()){
 if(existsSync(join(out,'stop-request.json'))){matrix.status='INTERRUPTED';matrix.stopRequest=readJson(join(out,'stop-request.json'));break outer;}
 const profile=readJson(profilePath),fixture=readJson(profile.fixture),id=`${repetition}-gui-${index}`,folder=join(out,id),root=join(folder,'project');mkdirSync(folder,{recursive:true});
 const sourceFiles=walk(fixture.root).filter(p=>!p.split(/[\\/]/u).includes('.aigame')),known=new Map(Object.entries(fixture.hashes).map(([p,h])=>[resolve(p),h]));for(const p of sourceFiles)assert.equal(hashFile(p),known.get(resolve(p)),p);
 cpSync(fixture.root,root,{recursive:true,filter:p=>!p.split(/[\\/]/u).includes('.aigame')});
 const sourceHashes=Object.fromEntries(walk(root).map(p=>[resolve(p),hashFile(p)]));
 const job={id,folder,root,profile:resolve(profilePath),preset:typeof profile.preset==='string'?'animation':profile.preset.id,repetition,contract:contractPath,appRoot:prepared.applicationRoot,python,hashes:{...hashes,...sourceHashes}},jobPath=join(folder,'job.json');write(jobPath,job);
 const env={...process.env,NODE_OPTIONS:''};delete env.ELECTRON_RUN_AS_NODE;
 const child=spawn(prepared.runtimeExecutable,[probe,jobPath],{windowsHide:true,env,stdio:['ignore','pipe','pipe']});let stdout='',stderr='',forcedTestTree=false;
 child.stdout.on('data',b=>{stdout+=b;process.stdout.write(b);});child.stderr.on('data',b=>{stderr+=b;});
 const watchdog=setTimeout(()=>{if(child.exitCode===null){forcedTestTree=true;write(join(folder,'watchdog.json'),{pid:child.pid,limitSeconds:contract.limits.cellSeconds+90,ownedSpawn:true});try{execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,timeout:15000,stdio:'pipe'});}catch(error){writeFileSync(join(folder,'watchdog-error.txt'),String(error));}}},(contract.limits.cellSeconds+90)*1000);
 const exitCode=await new Promise(r=>{child.once('error',error=>{stderr+=String(error);r(-1);});child.once('close',r);});clearTimeout(watchdog);
 writeFileSync(join(folder,'actor.stdout.txt'),stdout);writeFileSync(join(folder,'actor.stderr.txt'),stderr);
 const resultPath=join(folder,'result.json');if(!existsSync(resultPath))write(resultPath,{status:'FAIL',id,error:'Actor exited without a result',exitCode,forcedTestTree});const row=readJson(resultPath);
 matrix.cells.push({id,preset:job.preset,repetition,exitCode,forcedTestTree,status:row.status,result:resultPath,sha256:hashFile(resultPath)});write(join(out,'result.json'),matrix);
 if(exitCode!==0||row.status!=='PASS'||forcedTestTree){matrix.status='FAIL';break outer;}
}
if(matrix.status==='RUNNING')matrix.status='PASS';matrix.changedInputs=Object.entries(hashes).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);if(matrix.changedInputs.length)matrix.status='FAIL';
matrix.artifacts=Object.fromEntries(walk(out).filter(p=>resolve(p)!==resolve(join(out,'result.json'))).map(p=>[p,hashFile(p)]));write(join(out,'result.json'),matrix);console.log(JSON.stringify({matrix:join(out,'result.json'),status:matrix.status,cells:matrix.cells.length}));process.exitCode=matrix.status==='PASS'?0:1;
