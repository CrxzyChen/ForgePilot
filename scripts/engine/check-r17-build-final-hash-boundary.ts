import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { build } from 'esbuild';
import { StudioGameBuildService, type GameBuildReport } from '../../studio/workspace/studio-game-build-service.ts';
import { hashFile, readJson, runEngineGate } from './evidence.ts';
const sourcePath='artifacts/engine-functional/R17/P88-02-build-return/run-Q9zVvR/result.json';
const source=readJson<{artifactHashes:Record<string,string>}>(sourcePath);
const templatePath=Object.keys(source.artifactHashes).find(p=>p.endsWith('2d-actual-report.json'))!;
assert.equal(hashFile(templatePath),source.artifactHashes[templatePath]);const template=readJson<GameBuildReport>(templatePath);
const fixturePath='artifacts/engine-functional/r17-authoring-fixture-v5/prepared-rWVgmF/fixture.json';
const seed=readJson<{presets:{preset:string;root:string;sourceHashes:Record<string,string>}[]}>(fixturePath).presets.find(p=>p.preset==='2d')!;
for(const[p,h]of Object.entries(seed.sourceHashes))assert.equal(hashFile(join(seed.root,p)),h);
const playerPath='artifacts/engine-functional/r16-player-gpu-error-scope-build/prepared-8iip8ij7/build-binding.json';const player=readJson<{executable:string;executableSha256:string}>(playerPath);assert.equal(hashFile(player.executable),player.executableSha256);
const base=resolve('artifacts/engine-functional/r17-build-final-hash');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-'));
const limit=262144,bytes=(value:unknown)=>Buffer.byteLength(JSON.stringify(value)),oldRoot=join(dirname(templatePath),'2d');
const fixtures=[0,1].map(extra=>{
  const root=join(out,extra?'plus-one':'exact');cpSync(seed.root,root,{recursive:true});
  const candidate={...template,engineVersion:'',outputDirectory:join(root,relative(oldRoot,template.outputDirectory)),zipPath:join(root,relative(oldRoot,template.zipPath))};
  const engineVersion='x'.repeat(limit+extra-bytes(candidate));candidate.engineVersion=engineVersion;assert.equal(bytes(candidate),limit+extra);
  assert(bytes({...candidate,zipSha256:null})<limit);
  return{extra,root,engineVersion,candidate};
});
const preactor=join(out,'preactor.json');writeFileSync(preactor,JSON.stringify({identity:'r17-build-final-hash-boundary/1',actorsStarted:0,limit,fixture:'Synthetic host engineVersion padding at actual builder constructor; real compiler/file/hash/archive paths. Not installed metadata or Player execution qualification.',cases:fixtures.map(f=>({root:f.root,finalBytes:bytes(f.candidate),nullHashBytes:bytes({...f.candidate,zipSha256:null}),engineVersionBytes:f.engineVersion.length})),formalAdmission:false},null,2));
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});const artifacts:string[]=[];
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-02-build-final-hash','ACTUAL_BUILDER_FINAL_HASH_WIDTH',fixtures.map(f=>({id:f.extra?'final-hash-plus-one':'final-hash-exact',async run(){
  const instance=new StudioGameBuildService({projectRoot:f.root,runtimeExecutablePath:player.executable,uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf'),engineVersion:f.engineVersion});
  if(f.extra){await assert.rejects(instance.execute('build.windows'),{code:'BUILD_REPORT_BUDGET_EXCEEDED'});assert(!existsSync(f.candidate.zipPath));assert(!existsSync(join(f.candidate.outputDirectory,'BUILD-MANIFEST.json')));assert(!existsSync(join(f.root,'.aigame/local/builds/development.json')));return{finalBytes:limit+1,nullHashWouldFit:true,archivePublished:false};}
  const report=await instance.execute('build.windows');assert.equal(bytes(report),limit);assert.equal(hashFile(report.zipPath),report.zipSha256);assert.notEqual(report.zipSha256,'0'.repeat(64));assert.deepEqual(instance.readReport('development'),report);
  const path=join(out,'exact-report.json');writeFileSync(path,JSON.stringify(report,null,2));artifacts.push(path,report.zipPath);return{finalBytes:bytes(report),realZipHashVerified:true,archivePublished:true};
}})),[process.argv[1]!,sourcePath,templatePath,fixturePath,playerPath,player.executable,preactor,'docs/design/R17-BUILD-RETURN-CONTRACT-v1.json',...Object.keys(deps.metafile!.inputs),...fixtures.flatMap(f=>Object.keys(seed.sourceHashes).map(p=>join(f.root,p)))],()=>artifacts);
