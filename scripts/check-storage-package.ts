import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { readPackageVerification, verifyGamePackage } from '../studio/workspace/game-package-verification.ts';
import { createScratch, removeScratch } from '../studio/workspace/workspace-storage.mjs';

const fixture = createScratch('package-test');
const base = resolve('artifacts/evidence/storage-layout');
mkdirSync(base,{recursive:true});
const evidence = mkdtempSync(join(base,'run-'));
const hash = (path:string) => createHash('sha256').update(readFileSync(path)).digest('hex');
try {
  const projects = join(fixture,'projects');
  mkdirSync(projects);
  const engineVersion = JSON.parse(readFileSync('package.json','utf8')).version;
  const {root} = new ProjectManager({templateRoot:resolve('templates'),storageDirectory:join(fixture,'manager'),engineVersion})
    .createProject({parentDirectory:projects,directoryName:'storage-check',name:'Storage check',preset:'empty-3d',initializeGit:false});
  const player = resolve('target/debug',process.platform==='win32'?'ai-game-player.exe':'ai-game-player');
  const service = new StudioGameBuildService({projectRoot:root,runtimeExecutablePath:player,engineVersion,
    uiFontPath:resolve('third-party/ai-game-sans-sc/AIGameSansSC.ttf')});
  const build = await service.execute('build.native',{profile:'release'});
  assert(build.ok && build.zipSha256 && build.zipPath);
  assert.equal(hash(build.zipPath),build.zipSha256);
  const options = {projectRoot:root,runtimeExecutablePath:player,profile:build.profile,expectedZipSha256:build.zipSha256};
  const receipts = [await verifyGamePackage(options),await verifyGamePackage(options)];
  for (const receipt of receipts) {
    assert.deepEqual(readPackageVerification(root,receipt.verificationId),receipt);
    assert.equal(receipt.nativeWindow.framesPresented,5);
    assert.equal(hash(join(root,receipt.frame.path)),receipt.frame.sha256);
    assert(!existsSync(join(root,receipt.evidencePath,'extracted')));
    assert(!existsSync(join(root,receipt.evidencePath,'verified-package.zip')));
  }
  const archives = join(root,'.aigame/local/package-verifications/archives');
  assert.deepEqual(readdirSync(archives),[build.zipSha256+'.zip']);
  const screenshot = 'verified-player.png';
  copyFileSync(join(root,receipts[0]!.frame.path),join(evidence,screenshot));
  const result = {ok:true,buildId:build.buildId,zipSha256:build.zipSha256,bytes:readFileSync(build.zipPath).length,
    verifiedFiles:receipts[0]!.verifiedFiles,verifications:receipts.map(r=>r.verificationId),
    nativeWindow:receipts[0]!.nativeWindow,screenshot,frameSha256:receipts[0]!.frame.sha256};
  writeFileSync(join(evidence,'result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({evidence,...result}));
} catch (error) {
  writeFileSync(join(evidence,'failure.txt'),String(error instanceof Error?error.stack:error));
  throw error;
} finally { removeScratch(fixture,'package-test'); }
