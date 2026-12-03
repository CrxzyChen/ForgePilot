import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { runEngineGate } from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','controller-time-baseline','BASELINE',[{
  id:'controller-relative-pause-speed-aware-time-and-selected-controller-unavailable-before-construction',run(){
    assert.equal(existsSync('crates/animation/src/controller_time.rs'),false);
    assert.throws(()=>nativeAnimationSelection({version:'native-scene-animation/3',source:'animations/clocks.json',skins:'animations/skins.json',controllers:'animations/controllers.json'},'game-project/9'),(e:unknown)=>(e as {code:string}).code==='NATIVE_ANIMATION_INVALID');
    return {controllerTime:'NOT_IMPLEMENTED',selectedController:'NOT_IMPLEMENTED_UNAVAILABLE',scope:'Supplemental immutable unavailability baseline, no functional acceptance.'};
  }
}],['scripts/engine/check-r15-controller-time-baseline.ts','scripts/engine/evidence.ts','docs/design/R15-CONTROLLER-TIME-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','crates/animation/src/lib.rs','studio/compiler/native-animation.ts']);
