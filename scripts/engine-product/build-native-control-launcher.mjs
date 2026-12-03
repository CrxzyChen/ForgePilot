import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { hashFile } from '../engine/evidence.ts';
import { resolveBuildEnvironment } from '../msvc-environment.mjs';

const out = mkdtempSync(resolve('artifacts/engine-product/N08/native-control-build-'));
const target = join(out, 'target');
const inputs = ['Cargo.toml','Cargo.lock','rust-toolchain.toml','.cargo/config.toml',
  'crates/engine-mcp/Cargo.toml','crates/engine-mcp/src/main.rs',
  'docs/development/contracts/N08-NATIVE-CONTROL-MEMORY.md',
  'docs/development/contracts/N08-NATIVE-CONTROL-ENTRY-ADAPTER.md',
  'scripts/msvc-environment.mjs',process.argv[1]];
const hashes = Object.fromEntries(inputs.map(p => [resolve(p),hashFile(p)]));
const env = resolveBuildEnvironment(); assert(env);
const commands = [];
for (const args of [['--version','--verbose'],['build','--offline','--locked','-p','ai-game-engine-mcp','--target-dir',target]]) {
  const command = args[0] === '--version' ? 'rustc' : 'cargo';
  const run = spawnSync(command,args,{env,encoding:'utf8',windowsHide:true,timeout:120000});
  commands.push({command,args,exit:run.status,error:run.error?.message,stdout:run.stdout,stderr:run.stderr});
  writeFileSync(join(out,'commands.json'),JSON.stringify(commands,null,2));
  assert.equal(run.status,0,run.stderr); assert(!run.error);
}
for (const [p,h] of Object.entries(hashes)) assert.equal(hashFile(p),h,p);
const executable = join(target,'debug','aigame-mcp.exe');
const result = {identity:'native-control-launcher-build/1',status:'BUILT_NOT_QUALIFIED',
  executable,binarySha256:hashFile(executable),hashes,commands,isolatedTarget:true,
  installed:false,published:false,qualification:'NOT_RUN'};
const path = join(out,'result.json');writeFileSync(path,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({result:path,status:result.status}));
