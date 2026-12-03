import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import contract from '../../docs/design/R15-CONTROLLER-EVENT-CONTRACT.json' with { type: 'json' };
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { runEngineGate } from './evidence.ts';

await runEngineGate(
  'R15', 'r15-render-animation/1', 'controller-event-baseline', 'BASELINE',
  [{
    id: 'selected-controller3-event-cursor-admission-is-unavailable-before-construction',
    run() {
      assert.equal(contract.events.actorsPerTickMax, 32);
      assert.equal(contract.events.eventsPerTickMax, 256);
      assert.equal(contract.selection.currentAvailability, 'NOT_IMPLEMENTED_UNAVAILABLE');
      assert.equal(existsSync('crates/animation/src/controller_events.rs'), false);
      const rejected: { version: string; code: string; detail: string }[] = [];
      for (const version of ['native-scene-animation/3', 'native-animation-controller/1']) {
        assert.throws(() => nativeAnimationSelection({
          version, source: 'animations/clocks.json', skins: 'animations/skins.json',
          controllers: 'animations/controllers.json',
        }, 'game-project/9'), (error: unknown) => {
          const e = error as { code: string; message: string };
          assert.equal(e.code, 'NATIVE_ANIMATION_INVALID');
          rejected.push({ version, code: e.code, detail: e.message });
          return true;
        });
      }
      return {
        featureStatus: 'NOT_IMPLEMENTED_UNAVAILABLE', rejected,
        coreStatus: 'NOT_IMPLEMENTED',
        selectedControllerStatus: 'NOT_IMPLEMENTED',
        scope: 'Immutable supplemental unavailability baseline; not a replacement for P81-02 or functional acceptance.',
      };
    },
  }],
  [
    'scripts/engine/check-r15-controller-event-baseline.ts',
    'scripts/engine/evidence.ts',
    'docs/design/R15-CONTROLLER-EVENT-CONTRACT.json',
    'docs/design/R15-RENDER-ANIMATION-CONTRACT.json',
    'studio/compiler/native-animation.ts',
    'crates/animation/src/lib.rs',
    'crates/engine-runtime/src/native_execution/animation_clock.rs',
  ],
);
