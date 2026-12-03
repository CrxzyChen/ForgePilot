import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { runEngineGate } from './evidence.ts';
await runEngineGate('R15','r15-render-animation/1','locomotion-baseline','BASELINE',[{
  id:'two-state-controller-core-and-selected-project-admission-unavailable-before-construction',
  run() {
    assert.equal(existsSync('crates/animation/src/locomotion_controller.rs'),false);
    assert.throws(() => nativeAnimationSelection({version:'native-scene-animation/3',source:'animations/clocks.json',skins:'animations/skins.json',controllers:'animations/controllers.json'},'game-project/9'),
      (e:unknown) => (e as {code:string}).code === 'NATIVE_ANIMATION_INVALID');
    return {core:'NOT_IMPLEMENTED',compiler:'NOT_IMPLEMENTED_UNAVAILABLE',parent:'NOT_RUN',scope:'Immutable supplemental unavailability baseline, not functional acceptance or a replacement for P81-02.'};
  },
}],['scripts/engine/check-r15-locomotion-baseline.ts','scripts/engine/evidence.ts','docs/design/R15-LOCOMOTION-CONTROLLER-CONTRACT.json','docs/design/R15-RENDER-ANIMATION-CONTRACT.json','studio/compiler/native-animation.ts','crates/animation/src/lib.rs']);
