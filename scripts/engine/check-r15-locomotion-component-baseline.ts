import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync,readFileSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','locomotion-component-baseline','BASELINE',[{
  id:'strict-controller-component-codec-and-native-controller-adapter-unavailable-before-construction',
  run(){
    assert.equal(existsSync('crates/engine-runtime/src/native_execution/animation_clock/locomotion_component.rs'),false);
    const source=JSON.parse(readFileSync('fixtures/engine/runtime/animation-clock-source.json','utf8'));
    source.animation.controllers={version:'native-locomotion-component/1'};
    const r=spawnSync('target/debug/game-runtime.exe',[],{input:JSON.stringify({protocol:'native-session/6',command:source})+'\n',encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:1024*1024});
    assert(!r.error);assert.equal(r.status,0);
    const response=JSON.parse(r.stdout.trim());assert.equal(response.ok,false);assert.equal(response.error.code,'SDK_REQUEST_INVALID');assert.match(response.error.detail,/unknown field.*controllers/u);
    return {codec:'NOT_IMPLEMENTED',runtimeController:'NOT_IMPLEMENTED_UNAVAILABLE',source,response,stderr:r.stderr,scope:'Immutable supplemental baseline; no P82-02 acceptance.'};
  },
}],['scripts/engine/check-r15-locomotion-component-baseline.ts','scripts/engine/evidence.ts','docs/design/R15-LOCOMOTION-COMPONENT-CONTRACT.json','docs/design/R15-LOCOMOTION-CONTROLLER-CONTRACT.json','fixtures/engine/runtime/animation-clock-source.json','crates/engine-runtime/src/native_execution/animation_clock.rs','target/debug/game-runtime.exe']);
