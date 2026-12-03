import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','deformation-runtime-baseline','BASELINE',[{
  id:'clock7-deformation-source-rejected-before-runtime-installation',run(){
    assert.equal(existsSync('crates/engine-runtime/src/native_execution/animation_clock/deformations.rs'),false);
    const program=JSON.parse(readFileSync('fixtures/engine/runtime/animation-clock-source.json','utf8'));
    program.animation.version='native-animation-clocks/7';program.animation.deformations={constraints:{},morph:{},bindings:[]};
    const child=spawnSync('target/debug/game-runtime.exe',[],{encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:1024*1024,
      input:JSON.stringify({protocol:'native-session/6',command:program})+'\n'});
    assert(!child.error);assert.equal(child.status,0);const response=JSON.parse(child.stdout.trim());
    assert.equal(response.ok,false);assert.equal(response.error.code,'SDK_REQUEST_INVALID');assert.match(response.error.detail,/unknown field.*deformations/u);
    return{program,response,scope:'Immutable real clock7 source rejection before installation; not functionality acceptance.'};
  },
}],['scripts/engine/check-r15-deformation-runtime-baseline.ts','scripts/engine/evidence.ts','docs/design/R15-DEFORMATION-RUNTIME-CONTRACT.json',
  'fixtures/engine/runtime/animation-clock-source.json','crates/engine-runtime/src/native_execution/animation_clock.rs','target/debug/game-runtime.exe']);
