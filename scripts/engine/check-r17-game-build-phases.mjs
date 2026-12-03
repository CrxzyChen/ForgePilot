import assert from 'node:assert/strict';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,relative,resolve} from 'node:path';
import {build} from 'esbuild';
import {StudioGameBuildService} from '../../studio/workspace/studio-game-build-service.ts';
import {WorkspaceCommandCostObserver as Observer} from '../../studio/workspace/workspace-command-cost.ts';
import {r17SourceFiles} from './r17-authoring-fixture-v5.ts';
import {hashFile,readJson,runEngineGate} from './evidence.ts';

const contract='docs/design/R17-GAME-BUILD-PHASES-v2.json',fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture=readJson(fixturePath),base=resolve('artifacts/engine-functional/r17-game-build-phases');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),rows=[],raw=join(out,'observations.json');
const flush=()=>writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');flush();
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],contract,fixturePath,process.execPath,'package-lock.json','target/debug/ai-game-player.exe','third-party/ai-game-sans-sc/AIGameSansSC.ttf',...Object.keys(deps.metafile.inputs)]);
for(const seed of fixture.presets)for(const[p,h]of Object.entries(seed.sourceHashes)){const source=join(seed.root,p);assert.equal(hashFile(source),h);inputs.add(source);}
const cases=[{id:'v1-preserved-v2-selected-and-original-error',async run(){
 const old=new Observer('workspace-command-cost/1');await assert.rejects(old.run('build.windows',()=>1),/WORKSPACE_COST_COMMAND/);assert.equal(old.snapshot().format,'workspace-command-cost/1');
 const observer=new Observer('workspace-command-cost/2'),error=new Error('original');await assert.rejects(observer.run('build.windows',()=>{throw error;}),e=>e===error);assert.equal(observer.snapshot().format,'workspace-command-cost/2');assert.equal(observer.snapshot().state,'FAILED');rows.push({id:'selection',sample:observer.snapshot()});flush();
}}];
for(const seed of fixture.presets)cases.push({id:seed.preset+'/default-observed-development-release-and-failure',async run(){
 new Observer('workspace-command-cost/2');
 const reports=[],sourceMaps=root=>Object.fromEntries(r17SourceFiles(root).filter(p=>!relative(root,p).replaceAll('\\','/').startsWith('out/')).map(p=>[relative(root,p).replaceAll('\\','/'),hashFile(p)]));
 for(const profile of ['development','release']){
  const pair=[];
  for(const mode of ['default','observed']){
   const root=join(out,seed.preset,profile,mode);mkdirSync(root,{recursive:true});for(const p of Object.keys(seed.sourceHashes)){const target=join(root,p);mkdirSync(dirname(target),{recursive:true});copyFileSync(join(seed.root,p),target);}
   const sourceBefore=sourceMaps(root),service=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:resolve('target/debug/ai-game-player.exe'),uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),engineVersion:'0.4.0-preview.1'}),observer=mode==='observed'?new Observer('workspace-command-cost/2'):null;
   const report=observer?await observer.run('build.windows',()=>service.execute('build.windows',{profile})):await service.execute('build.windows',{profile});
   assert.equal(report.ok,true);assert.equal(report.profile,profile);assert.equal(hashFile(report.zipPath),report.zipSha256);assert.deepEqual(readJson(join(root,'.aigame/local/builds',profile+'.json')),report);
   for(const[p,h]of Object.entries(report.files))assert.equal(hashFile(join(report.outputDirectory,p)),h,p);
   assert.deepEqual(sourceMaps(root),sourceBefore);assert.deepEqual(service.readReport(profile),report);
   if(observer){const sample=observer.snapshot();assert.equal(sample.complete,true);assert.equal(sample.state,'SUCCEEDED');for(const name of readJson(contract).phases.filter(p=>p!=='build-report-read'))assert(sample.records.some(r=>r.phase===name),name);assert.equal(sample.records.filter(r=>r.phase==='build-source-revision').length,3);assert(Buffer.byteLength(JSON.stringify(sample))<=65536);}
   const readObserver=new Observer('workspace-command-cost/2');assert.deepEqual(await readObserver.run('build.read_report',()=>service.execute('build.read_report',{profile})),report);assert(readObserver.snapshot().records.some(r=>r.phase==='build-report-read'));
   pair.push(report);reports.push({profile,mode,root,sourceBefore,sourceAfter:sourceMaps(root),report,sample:observer?.snapshot()??null,readSample:readObserver.snapshot()});rows.push(reports.at(-1));flush();
   const config=join(root,'build',`windows.${profile}.json`),prior=readFileSync(config),beforeReceipt=hashFile(join(root,'.aigame/local/builds',profile+'.json'));writeFileSync(config,'{');const failed=new Observer('workspace-command-cost/2');
   try{await assert.rejects(failed.run('build.windows',()=>service.execute('build.windows',{profile})),{code:'BUILD_CONFIG_INVALID'});assert.equal(failed.snapshot().state,'FAILED');assert(failed.snapshot().records.some(r=>r.phase==='build-config-read'&&r.status==='FAILED'));assert.equal(hashFile(join(root,'.aigame/local/builds',profile+'.json')),beforeReceipt);assert(!failed.snapshot().records.some(r=>r.phase==='build-output-select'));rows.push({preset:seed.preset,profile,mode,failure:failed.snapshot()});flush();}finally{writeFileSync(config,prior);}assert.deepEqual(sourceMaps(root),sourceBefore);
  }
  assert.deepEqual(pair[0].files,pair[1].files);assert.equal(pair[0].reproducibleCoreHash,pair[1].reproducibleCoreHash);
 }
 return{builds:4,profiles:2,sourceRestored:true,payloadParity:true,failedConfigs:4};
}});
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','game-build-phases','BASELINE',cases,[...inputs],()=>[raw]);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status}));
