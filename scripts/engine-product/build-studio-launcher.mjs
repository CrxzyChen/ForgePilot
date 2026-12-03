import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { resolveBuildEnvironment } from '../msvc-environment.mjs';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/studio-launcher-build-'));
const inputs = ['Cargo.toml','Cargo.lock','rust-toolchain.toml','.cargo/config.toml',
  'studio/electron/native-launcher/Cargo.toml','studio/electron/native-launcher/src/main.rs',
  'docs/development/contracts/N08-STUDIO-STARTUP-CAPACITY.md',process.argv[1],
  'scripts/msvc-environment.mjs'];
const hashes = Object.fromEntries(inputs.map(p=>[resolve(p),hashFile(p)]));
const env = resolveBuildEnvironment(); assert(env);
const commands = [];
for (const args of [['--version','--verbose'],['build','--offline','--locked','-p','studio-launcher'],['build','--offline','--locked','--release','-p','studio-launcher']]) {
  const command = args[0]==='--version' ? 'rustc' : 'cargo';
  const run = spawnSync(command,args,{env,encoding:'utf8',windowsHide:true,timeout:120000});
  commands.push({command,args,exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});
  writeFileSync(join(out,'commands.json'),JSON.stringify(commands,null,2));
  assert.equal(run.status,0,run.stderr); assert(!run.error);
}
for(const [p,h] of Object.entries(hashes))assert.equal(hashFile(p),h,p);
const executable = resolve('target/debug',process.platform==='win32'?'studio-launcher.exe':'studio-launcher');
const releaseExecutable = resolve('target/release',process.platform==='win32'?'studio-launcher.exe':'studio-launcher');
const result = {identity:'studio-launcher-build/1',status:'BUILT_NOT_QUALIFIED',executable,
  binarySha256:hashFile(executable),releaseExecutable,releaseSha256:hashFile(releaseExecutable),hashes,commands,installed:false,published:false,qualification:'NOT_RUN'};
const path = join(out,'result.json'); writeFileSync(path,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({result:path,executable,status:result.status}));
