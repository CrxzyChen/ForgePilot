import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {fontFixture} from '../fonts/fixture.mjs';
import {StudioGameBuildService} from '../../../studio/workspace/studio-game-build-service.ts';
import {verifyGamePackage} from '../../../studio/workspace/game-package-verification.ts';
import {desktopTarget} from '../../../studio/contracts/desktop-target.ts';
const [bindingArg,attempt]=process.argv.slice(2),binding=JSON.parse(readFileSync(bindingArg)),exe=resolve(dirname(bindingArg),binding.executable);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
assert.equal(sha(exe),binding.sha256);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
const out=resolve('artifacts/engine-product/N12','desktop-platforms-export-'+attempt);mkdirSync(out);
const root=join(out,'project');mkdirSync(root);fontFixture(root);
const service=new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:exe,engineVersion:'0.1.1',uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
try {
 const report=await service.execute('build.native',{profile:'release'});assert.equal(report.ok,true);assert.equal(report.target,desktopTarget(process.platform,process.arch));
 assert.equal(report.executable.endsWith('.exe'),process.platform==='win32');
 const verified=await verifyGamePackage({projectRoot:root,runtimeExecutablePath:exe,profile:'release',expectedZipSha256:report.zipSha256});
 assert.equal(sha(exe),binding.sha256);for(const [p,h]of Object.entries(binding.sources))assert.equal(sha(p),h,p);
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target:report.target,binarySha256:binding.sha256,report,verified,scope:'Current target native export, verified extracted trusted executable startup; no installation, signing or distribution qualification'},null,2)+'\n',{flag:'wx'});
 console.log('PASS native export',report.target);
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',error:String(error),stack:error.stack},null,2)+'\n',{flag:'wx'});throw error;}
