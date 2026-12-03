import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdirSync,mkdtempSync,readdirSync,writeFileSync} from 'node:fs';
import {join,relative,resolve} from 'node:path';
import {gunzipSync} from 'node:zlib';
import {readFileSync} from 'node:fs';
import {build} from 'esbuild';
import {hashFile,readJson} from './evidence.ts';
const profilePath='docs/testing/R17-AUTHORING-REQUEST-PHASES-v1.json',profile=readJson(profilePath),fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json',fixture=readJson(fixturePath);
const replayPath='docs/testing/R17-WORKBENCH-LOCK-FAILURE-REPLAY-v1.json',replay=readJson(replayPath),retainedPath='artifacts/engine-functional/r17-workbench-lock-failure-replay/diagnostic-v71VlL/result.json',retained=readJson(retainedPath).retainedProject,failed=readJson(replay.failedCell.path);
assert.equal(hashFile(replay.failedCell.path),replay.failedCell.sha256);
const walk=root=>readdirSync(root,{withFileTypes:true}).flatMap(d=>d.isDirectory()?walk(join(root,d.name)):[join(root,d.name)]);
const inventory=root=>Object.fromEntries(walk(root).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));assert.deepEqual(inventory(replay.sourceRoot),retained);
const base=resolve('artifacts/engine-functional/r17-authoring-request-phases');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),actor=resolve('scripts/engine/r17-authoring-request-phase-case.mjs'),runtime=resolve('node_modules/electron/dist/electron.exe');
const deps=await build({entryPoints:[actor,'studio/workspace/compute-service-host.ts','studio/workspace/changesets/preview-worker.ts'],platform:'node',format:'esm',bundle:true,packages:'external',write:false,metafile:true,outdir:join(out,'unused'),logLevel:'silent'});
const paths=[process.argv[1],actor,runtime,profilePath,fixturePath,replayPath,retainedPath,replay.failedCell.path,...Object.keys(deps.metafile.inputs),...['game-runtime','kernelctl','ai-game-player','studio-compute-guard'].map(n=>resolve('target/debug',n+'.exe')),...walk(replay.sourceRoot),...fixture.presets.flatMap(s=>walk(s.root))];
const bindings=Object.fromEntries([...new Set(paths)].map(p=>[p,hashFile(p)]));
const report={identity:profile.identity,status:'RUNNING',bindings,jobs:[],pairs:[],qualification:'NOT_RUN',formalAdmission:false};const save=()=>writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');save();
for(const input of profile.inputs)for(const mode of profile.modes){
 const seed=fixture.presets.find(p=>p.preset===(input.startsWith('2d')?'2d':'mixed')),prefix=input.includes('failed-prefix'),sourceRoot=prefix?replay.sourceRoot:seed.root;
 const proposal=prefix?failed.actions.at(-1).spec.input:{summary:'Neutral current '+input,operations:[fixture.inputs.find(p=>p.preset===seed.preset).cycles[input.startsWith('2d')?0:1].operations[7]]};
 const directory=join(out,input+'-'+mode);mkdirSync(directory);const config=join(directory,'config.json');writeFileSync(config,JSON.stringify({input,mode,sourceRoot,sourceInventory:prefix?retained:inventory(sourceRoot),proposal},null,2)+'\n');
 const row={input,mode,config:{path:config,sha256:hashFile(config)},status:'RUNNING'};report.jobs.push(row);save();
 const child=spawn(runtime,[actor,config],{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,ELECTRON_RUN_AS_NODE:'1'}});row.pid=child.pid;save();let stdout='',stderr='',forced=false;child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);
 const timer=setTimeout(()=>{forced=true;child.kill();},120000);try{row.exit=await new Promise(r=>{child.once('error',e=>r({code:null,error:String(e)}));child.once('close',(code,signal)=>r({code,signal}));});}finally{clearTimeout(timer);}
 writeFileSync(join(directory,'stdout.log'),stdout);writeFileSync(join(directory,'stderr.log'),stderr);row.forced=forced;const result=join(directory,'result.json');row.result={path:result,sha256:hashFile(result)};const body=readJson(result);row.status=!forced&&row.exit.code===0&&body.status==='SCOPED_PHASES_COLLECTED'?'PASS':'FAIL';save();console.log(JSON.stringify({input,mode,status:row.status,result}));
}
for(const input of profile.inputs){const pair=report.jobs.filter(j=>j.input===input),ok=pair.every(j=>j.status==='PASS');if(ok){const left=readJson(pair[0].result.path),right=readJson(pair[1].result.path);for(let i=0;i<2;i++){const a=JSON.parse(gunzipSync(readFileSync(left.iterations[i].output.path))),b=JSON.parse(gunzipSync(readFileSync(right.iterations[i].output.path)));assert.deepEqual(a.proposal.files,b.proposal.files);}}report.pairs.push({input,complete:ok,proposalFilesEqual:ok});}
assert.deepEqual(inventory(replay.sourceRoot),retained);report.changedInputs=Object.entries(bindings).filter(([p,h])=>hashFile(p)!==h).map(([p])=>p);report.status=report.jobs.every(j=>j.status==='PASS')&&!report.changedInputs.length?'SCOPED_DIAGNOSTIC_COLLECTED':'FAIL';save();console.log(JSON.stringify({result:join(out,'result.json'),status:report.status}));process.exitCode=report.status==='FAIL'?1:0;
