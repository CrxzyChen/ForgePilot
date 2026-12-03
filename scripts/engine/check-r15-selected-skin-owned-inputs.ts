import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {buildSync} from 'esbuild';
import {createSelectedRenderAnimationFixture} from './selected-render-animation-fixture.ts';
import {verifiedRustRegression,rustInputs} from '../r10/architecture-rust-regression.ts';
import {runEngineGate,hashFile} from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-selected-skin-owned-inputs',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-selected-skin-owned-inputs/run-'));
const files:string[]=[];
const deps=buildSync({entryPoints:['scripts/engine/selected-render-animation-fixture.ts'],
  bundle:true,platform:'node',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R15','r15-render-animation/1','selected-skin-owned-inputs',
  'ACTUAL_GPU_PARITY_AND_LIFETIME_NOT_FRAME_PERFORMANCE', [{
  id:'original-device-case-plus-selected-owned-input-parity-pressure-rejection-and-release',
  run(){
    const rust=verifiedRustRegression();files.push(rust.report);
    const fixture=createSelectedRenderAnimationFixture(out);files.push(...fixture.files);
    const source=join(fixture.root,'assets/r15-part-0.glb');
    const input=join(out,'input'),output=join(out,'device');mkdirSync(input);mkdirSync(output);
    const adapted=join(input,'part-0.glb');copyFileSync(source,adapted);
    assert.equal(hashFile(source),hashFile(adapted));files.push(adapted);
    const args=['test','--locked','-p','ai-game-player','--bin','ai-game-player',
      'animation_gpu_cache::tests::animation_gpu_cache_textures_budget_and_isolation',
      '--','--ignored','--exact','--test-threads=1','--nocapture'];
    const process=spawnSync('cargo',args,{encoding:'utf8',windowsHide:true,
      timeout:180000,maxBuffer:16*1024*1024,env:{...globalThis.process.env,
        AIGAME_ANIMATION_SOURCE_FIXTURE:input,AIGAME_ANIMATION_SOURCE_OUTPUT:output}});
    const log=join(out,'original-device-process.json');
    writeFileSync(log,JSON.stringify({command:['cargo',...args],exit:process.status,
      error:process.error?.message,stdout:process.stdout,stderr:process.stderr},null,2));files.push(log);
    assert(!process.error);assert.equal(process.status,0,process.stdout+process.stderr);
    assert.match(process.stdout,/1 passed; 0 failed; 0 ignored/u);
    const original=JSON.parse(readFileSync(join(output,'gpu-accounting.json'),'utf8'));
    const parity=JSON.parse(readFileSync(join(output,'selected-owned-skin-parity.json'),'utf8'));
    assert.equal(original.result,'PASS');assert.equal(original.releasePayloadBytes,0);
    assert.equal(parity.result,'PASS');assert.equal(parity.actualGpuComparisons,5);
    assert.equal(parity.invalidInputsRejected,5);
    for(const key of ['exactGpuBounds','firstValidationPreserved','arcOwnersImmutableWhileCached',
      'entryAndBytePressureUncached','frameOwnersReleased','originalCaseIdentityAndIgnorePreserved'])
      assert.equal(parity[key],true,key);
    files.push(...readdirSync(output).map(p=>join(output,p)));
    return {originalCaseExecuted:1,explicitSkips:0,original,parity,
      fixtureAdaptation:'Exact original neutral GLB bytes; filename only, no geometry change',
      globalIgnoredCases:'REMAIN_UNACCEPTED',performanceQualification:'NOT_RUN'};
  }
}], [...rustInputs(),...Object.keys(deps.metafile!.inputs),
  'scripts/engine/check-r15-selected-skin-owned-inputs.ts',
  'docs/design/R15-SELECTED-SKIN-OWNED-INPUT-REUSE-CONTRACT.json',
  'target/debug/game-runtime.exe','target/debug/ai-game-player.exe'],()=>files);
