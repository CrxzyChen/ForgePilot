import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { verifiedRustRegression } from '../r10/architecture-rust-regression.ts';
import { runEngineGate } from '../engine/evidence.ts';

const rust = verifiedRustRegression();
const out = mkdtempSync(resolve('artifacts/engine-product/N06/gpu-accounting-'));
const selected = [
  ['static_resource_tests::static_resource_texture_hash_before_gpu_publication', 'texture-identity/result.json'],
  ['static_resource_tests::static_resource_gpu_mesh_and_texture_budget', 'mixed-budget/result.json'],
  ['static_resource_tests::static_resource_gpu_aggregate_budget', 'budget/result.json'],
  ['sprite_resource_budget_tests::sprite_owned_payload_and_legacy_observation_are_distinct', 'accounting/result.json'],
  ['sprite_resource_budget_tests::sprite_exact_budget_rejects_before_upload_and_recovers', 'budget/result.json'],
] as const;
const artifacts: string[] = [];
await runEngineGate('N06','engine-resource-gpu-accounting/1','resource-gpu-accounting',
  'FIVE_EXPLICIT_ORIGINAL_GPU_RESOURCE_CASES_NOT_DRIVER_MEMORY_QUALIFICATION', selected.map(([name, receipt], index) => ({
    id: name, run() {
      const original = rust.runs[1].cases.filter((c: {name:string}) => c.name === name);
      assert.equal(original.length, 1); assert(original[0].status.startsWith('ignored'));
      const folder = join(out,String(index)); mkdirSync(folder);
      const args = ['test','--locked','-p','ai-game-player','--bin','ai-game-player',name,'--','--ignored','--exact','--nocapture','--test-threads=1'];
      const child = spawnSync('cargo',args,{windowsHide:true,encoding:'utf8',timeout:180000,maxBuffer:8*1024*1024,
        env:{...process.env,AIGAME_STATIC_RESOURCE_ARTIFACTS:folder,AIGAME_SPRITE_BUDGET_ARTIFACTS:folder,AIGAME_ANIMATION_PROFILE:'1'}});
      const log = join(folder,'process.json');writeFileSync(log,JSON.stringify({command:['cargo',...args],exit:child.status,error:child.error?.message,stdout:child.stdout,stderr:child.stderr},null,2));
      assert(!child.error);assert.equal(child.status,0,child.stdout+child.stderr);
      assert(child.stdout.includes('test '+name+' ... ok'));assert.match(child.stdout,/1 passed; 0 failed; 0 ignored;/u);
      const adapter=child.stderr.split(/\r?\n/u).filter(line=>line.startsWith('animation-profile-adapter '));
      assert(adapter.length>0);assert(adapter.every(line=>/device_type: (DiscreteGpu|IntegratedGpu)/u.test(line)));
      const path=join(folder,receipt), result=JSON.parse(readFileSync(path,'utf8'));assert.equal(result.status,'PASS');
      if(index===1){assert.equal(result.textureBytes,128);assert.equal(result.combinedBytes,result.meshBytes+128);assert.equal(result.releaseToZero,true);}
      if(index===3){assert.equal(result.actualSpriteBytes,160);assert.equal(result.actualOwnedBytes,224);assert.equal(result.legacy.ownedResourcePayloadBytes,64);}
      if(index===4){assert.equal(result.rejectedBytes,143);assert.equal(result.oneSpriteExact,144);assert.equal(result.twoSpritesExact,224);}
      artifacts.push(...readdirSync(folder,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>join(e.parentPath,e.name)));
      return {receipt:path,result,adapter,originalStatus:original[0].status};
    },
  })),[import.meta.filename,'scripts/engine/evidence.ts','docs/development/contracts/N06-VERSIONED-RESOURCES.md',
    rust.report,...Object.keys(rust.hashes),...Object.keys(rust.binaries)],()=>artifacts);
