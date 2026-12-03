import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioGameBuildService, type GameBuildReport } from '../../studio/workspace/studio-game-build-service.ts';
import { workspaceFingerprint } from '../../studio/workspace/workspace-fingerprint.ts';
import { hashFile, readJson, runEngineGate, type EngineCase } from './evidence.ts';
const baseline=process.argv.includes('--baseline');
const contractPath='docs/design/R17-BUILD-RETURN-CONTRACT-v1.json';
const contract=readJson<{maxReturnedJsonBytes:number;cases:string[]}>(contractPath),limit=contract.maxReturnedJsonBytes;
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const fixture=readJson<{version:string;presets:{preset:string;root:string;sourceHashes:Record<string,string>}[]}>(fixturePath);
assert.equal(fixture.version,'r17-neutral-authoring-source/5');
const playerBinding='artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/build-binding.json';
const player=readJson<{executable:string;executableSha256:string}>(playerBinding);assert.equal(hashFile(player.executable),player.executableSha256);
const historicalBuild='artifacts/engine-functional/R17/P88-02-port-baseline/run-cLD2rD/result.json';
const historical=readJson<{cases:{id:string;status:string;details:{value:GameBuildReport}}[]}>(historicalBuild).cases.find(c=>c.id==='P88-02-C1/2d/build')!;
assert.equal(historical.status,'PASS');
const base=resolve('artifacts/engine-functional/r17-build-return');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const jsonBytes=(value:unknown)=>Buffer.byteLength(JSON.stringify(value));
const cases:EngineCase[]=[],inputs=[process.argv[1]!,contractPath,fixturePath,playerBinding,player.executable,historicalBuild,'package-lock.json','node_modules/typescript/lib/typescript.js','node_modules/typescript/package.json','third-party/ai-game-sans-sc/AIGameSansSC.ttf'];
const observations:unknown[]=[], artifacts:string[]=[];
const service=(root:string)=>new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:player.executable,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),engineVersion:'0.4.0-preview.1'});
function files(root:string):string[]{return existsSync(root)?readdirSync(root,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(root,e.name)):[join(root,e.name)]):[];}
const empty={...structuredClone(historical.details.value),engineVersion:''};const padding=limit-jsonBytes(empty);assert(padding>0);
for(const[id,text,rejected]of [
  ['read-exact-boundary','x'.repeat(padding),false],
  ['read-boundary-plus-one','x'.repeat(padding+1),true],
  ['read-escaped-utf8',('中😀\n"\\\ud800').repeat(15000),true],
]as const){
  const root=join(out,id),directory=join(root,'.aigame/local/builds');mkdirSync(directory,{recursive:true});
  const report={...empty,engineVersion:text},path=join(directory,'development.json');
  writeFileSync(path,JSON.stringify(report,null,2)+'\n');inputs.push(path);
  cases.push({id,async run(){const results=[];const instance=service(root),before=hashFile(path);
    for(const entry of ['direct','execute']){
      let outcome;
      try{const data=entry==='direct'?instance.readReport('development'):await instance.execute('build.read_report');outcome={status:'ACCEPTED',bytes:jsonBytes(data)};assert.deepEqual(data,report);}
      catch(reason){const error=reason as Error&{code?:string;details?:unknown};outcome={status:'REJECTED',code:error.code,details:error.details};}
      observations.push({id,entry,...outcome});results.push(outcome);
    }
    assert.equal(hashFile(path),before);
    for(const result of results)if(rejected){assert.equal('code'in result?result.code:undefined,'BUILD_REPORT_BUDGET_EXCEEDED',JSON.stringify(result));assert.equal((result.details as {maxReturnedBytes:number}).maxReturnedBytes,limit);}else{assert.equal(result.status,'ACCEPTED');assert.equal('bytes'in result?result.bytes:undefined,limit);}
    return{entries:2,compactBytes:jsonBytes(report),storedBytes:Buffer.byteLength(readFileSync(path)),rejected};
  }});
}
cases.push({id:'read-missing',async run(){const root=join(out,'missing');mkdirSync(root);const instance=service(root);assert.throws(()=>instance.readReport('development'),{code:'BUILD_REPORT_NOT_FOUND'});await assert.rejects(instance.execute('build.read_report'),{code:'BUILD_REPORT_NOT_FOUND'});return{entries:2};}});
const prepared=[];
for(const seed of fixture.presets){for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(seed.root,p)),h);const root=join(out,seed.preset);cpSync(seed.root,root,{recursive:true});inputs.push(...Object.keys(seed.sourceHashes).map(p=>join(root,p)));prepared.push({...seed,root});}
for(const project of prepared)cases.push({id:`build-normal-${project.preset}`,async run(){
  const instance=service(project.root),fingerprint=workspaceFingerprint(project.root),profile=project.preset==='2d'?'development':'release';
  const report=await instance.execute('build.windows',{profile});
  assert.equal(report.ok,true);assert(jsonBytes(report)<=limit);assert.equal(hashFile(report.zipPath),report.zipSha256);assert.deepEqual(instance.readReport(profile),report);assert.equal(workspaceFingerprint(project.root),fingerprint);
  for(const[path,hash]of Object.entries(report.files))assert.equal(hashFile(join(report.outputDirectory,path)),hash);
  const path=join(out,`${project.preset}-actual-report.json`);writeFileSync(path,JSON.stringify(report,null,2));artifacts.push(path,report.zipPath,join(report.outputDirectory,'BUILD-MANIFEST.json'));
  observations.push({id:`build-normal-${project.preset}`,status:'ACCEPTED',bytes:jsonBytes(report),buildId:report.buildId});
  return{profile,bytes:jsonBytes(report),fileCount:report.fileCount,zipHashVerified:true,sourceWrites:0};
}});
{
  const id='build-development-inventory-over-budget',seed=prepared.find(p=>p.preset==='2d')!,root=join(out,'large');cpSync(seed.root,root,{recursive:true});mkdirSync(join(root,'tests'),{recursive:true});
  for(let i=0;i<1600;i++){const path=join(root,'tests',`${String(i).padStart(4,'0')}-${'n'.repeat(91)}.txt`);writeFileSync(path,'neutral diagnostic fixture\n');inputs.push(path);}
  const reportRoot=join(root,'.aigame/local/builds');mkdirSync(reportRoot,{recursive:true});const prior=join(reportRoot,'development.json');writeFileSync(prior,JSON.stringify(historical.details.value,null,2));inputs.push(prior,...Object.keys(seed.sourceHashes).map(p=>join(root,p)));
  cases.push({id,async run(){
    const before=hashFile(prior),fingerprint=workspaceFingerprint(root);let outcome;
    try{const report=await service(root).execute('build.windows');const path=join(out,'large-actual-report.json');writeFileSync(path,JSON.stringify(report,null,2));artifacts.push(path);outcome={status:'ACCEPTED',bytes:jsonBytes(report),fileCount:report.fileCount,zipExists:existsSync(report.zipPath)};}
    catch(reason){const error=reason as Error&{code?:string;details?:unknown};outcome={status:'REJECTED',code:error.code,details:error.details};}
    const archiveFiles=files(join(root,'out')).filter(p=>p.endsWith('.zip')||p.endsWith('BUILD-MANIFEST.json'));
    observations.push({id,...outcome,priorReportUnchanged:hashFile(prior)===before,archiveFiles});
    assert.equal(workspaceFingerprint(root),fingerprint);
    assert.equal('code'in outcome?outcome.code:undefined,'BUILD_REPORT_BUDGET_EXCEEDED',JSON.stringify(outcome));assert.equal(hashFile(prior),before);assert.deepEqual(archiveFiles,[]);
    const details=outcome.details as {buildId:string;profile:string;maxReturnedBytes:number};assert.match(details.buildId,/^build:/);assert.equal(details.profile,'development');assert.equal(details.maxReturnedBytes,limit);
    return{rejected:true,diagnosticFiles:1600,priorReportUnchanged:true,archivesPublished:0,sourceWrites:0};
  }});
}
assert.deepEqual(cases.map(c=>c.id),contract.cases);
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({baseline,actorsStarted:0,limit,cases:cases.map(c=>c.id),runtimeExecutable:player.executable,runtimeSha256:player.executableSha256,formalAdmission:false,qualification:'NOT_RUN'},null,2));
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-build-return',baseline?'BASELINE':'ACTUAL_BUILD_AND_READ_REPORT_BOUNDS',cases,[...inputs,preactor,...Object.keys(deps.metafile!.inputs)],()=>{const path=join(out,'observations.json');writeFileSync(path,JSON.stringify({observations,formalAdmission:false,qualification:'NOT_RUN'},null,2));return[...artifacts,path];});
