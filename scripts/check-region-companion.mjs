import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { basename, join, resolve } from 'node:path';
import electron from 'electron';
import { regionSeed } from './region-companion-source.mjs';

const [outputParent, electronMain, player] = process.argv.slice(2);
assert(outputParent && electronMain && player,'Provide evidence directory, current Electron main and native Player.');
const main=resolve(electronMain), binary=resolve(player);
const output=fs.mkdtempSync(join(resolve(outputParent),'authoring-')), root=join(output,'project');
console.log(output);
fs.cpSync(regionSeed,root,{recursive:true,filter:path=>!['.git','.aigame','out'].includes(basename(path))});
const hash=path=>createHash('sha256').update(fs.readFileSync(path)).digest('hex');
const evidence={source:regionSeed,root,inputs:Object.fromEntries([
  'scripts/check-region-companion.mjs','scripts/region-companion-source.mjs','scripts/check-region-companion-authoring.mjs',
  'scripts/check-region-companion-delivery.mjs',main,binary,
].map(p=>[p,hash(p)])),stages:[]};
try {
  for(const mode of ['author','reopen','gameplay']) {
    const start=performance.now();
    const child = mode==='gameplay'
      ? spawnSync(process.execPath,['scripts/check-region-companion-delivery.mjs',root,binary],{encoding:'utf8',windowsHide:true,timeout:600000})
      : spawnSync(electron,['scripts/check-region-companion-authoring.mjs'],{encoding:'utf8',windowsHide:true,timeout:180000,
        env:{...process.env,AIGAME_STUDIO_ROOT:resolve('.'),AIGAME_STUDIO_USER_DATA:join(output,'profile'),AIGAME_STUDIO_UI2_GATE_PROJECT:root,
          AIGAME_COMPUTE_SERVICE_DIRECTORY:join(output,'service'),REGION_EDITOR_PHASE:mode,REGION_OUTPUT:output,REGION_MAIN:main}});
    fs.writeFileSync(join(output,mode+'.log'),String(child.error??'')+child.stdout+child.stderr);
    evidence.stages.push({mode,ms:performance.now()-start,code:child.status});
    console.log(mode,child.status);
    assert.equal(child.status,0,child.stderr?.slice(-2400));
  }
  evidence.status='PASS';
} catch(error) {
  evidence.status='FAIL';evidence.failure=error.stack;
  throw error;
} finally {
  fs.writeFileSync(join(output,'result.json'),JSON.stringify(evidence,null,2)+'\n');
}
