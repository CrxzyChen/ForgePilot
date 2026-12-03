import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { runEngineGate } from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','motion-controller-baseline','BASELINE',[{
  id:'pause-aware-graph-time-composition-and-selected-controller-unavailable-before-construction',run(){
    assert.equal(existsSync('crates/animation/src/motion_controller.rs'),false);
    assert.throws(()=>nativeAnimationSelection({version:'native-scene-animation/3',source:'animations/clocks.json',skins:'animations/skins.json',controllers:'animations/controllers.json'},'game-project/9'),(e:unknown)=>(e as {code:string}).code==='NATIVE_ANIMATION_INVALID');
    return {motionController:'NOT_IMPLEMENTED',selectedController:'NOT_IMPLEMENTED_UNAVAILABLE',scope:'Supplemental immutable baseline only.'};
  }
}],['scripts/engine/check-r15-motion-controller-baseline.ts','scripts/engine/evidence.ts','docs/design/R15-MOTION-CONTROLLER-CONTRACT.json','docs/design/R15-CONTROLLER-TIME-CONTRACT.json','docs/design/R15-LOCOMOTION-CONTROLLER-CONTRACT.json','crates/animation/src/lib.rs','studio/compiler/native-animation.ts']);
