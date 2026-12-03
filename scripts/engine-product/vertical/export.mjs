import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {StudioGameBuildService} from '../../../studio/workspace/studio-game-build-service.ts';
import {verifyGamePackage} from '../../../studio/workspace/game-package-verification.ts';
import {desktopTarget} from '../../../studio/contracts/desktop-target.ts';
import {currentNativeProcesses} from '../desktop-platforms/processes.mjs';
const [bindingArg,attempt,simulationAttempt,mixedAttempt]=process.argv.slice(2);
const binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const out=resolve('artifacts/engine-product/N12',`vertical-export-${attempt}`);mkdirSync(out);
assert.equal(sha(exe),binding.sha256);for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
assert.deepEqual(currentNativeProcesses(),[]);const cases=[];
try{
 for(const[kind,project]of [['2d',`physics-ordinary-${simulationAttempt}/player-2d/project`],['3d',`physics-ordinary-${simulationAttempt}/player-3d/project`],['mixed',`vertical-mixed-${mixedAttempt}/player/project/neutral-ui-audio`]]){
  const root=resolve('artifacts/engine-product/N12',project);
  const service=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:exe,engineVersion:'0.1.1',uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  const report=await service.execute('build.native',{profile:'release'});assert.equal(report.ok,true);assert.equal(report.target,desktopTarget(process.platform,process.arch));
  const verified=await verifyGamePackage({projectRoot:root,runtimeExecutablePath:exe,profile:'release',expectedZipSha256:report.zipSha256});
  cases.push({kind,status:'PASS',root,report,verified});writeFileSync(join(out,kind+'.json'),JSON.stringify(cases.at(-1),null,2)+'\n',{flag:'wx'});
  console.log('PASS offline native build and extracted executable',kind,report.target);
 }
 assert.deepEqual(currentNativeProcesses(),[]);assert.equal(sha(exe),binding.sha256);for(const[p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',binding:bindingArg,binarySha256:binding.sha256,sourcesUnchanged:true,cases,scriptSha256:sha(new URL(import.meta.url)),scope:'Source-derived 2D/3D/mixed ordinary fixtures, actual native release export and trusted extracted executable smoke via the same Studio build service. No network acquisition step; not signed/installed/published or performance/device qualified.'},null,2)+'\n',{flag:'wx'});
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(error),stack:error.stack,cases},null,2)+'\n',{flag:'wx'});throw error;}
