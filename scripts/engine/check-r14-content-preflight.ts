import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import contract from '../../docs/design/R14-PHYSICS-CONTENT-V2.json' with { type: 'json' };
import { nativeScenePhysics } from '../../studio/compiler/native-scene-physics.ts';
import { runEngineGate } from './evidence.ts';

await runEngineGate(
  'R14',
  contract.identity,
  'content-v2-preflight',
  'BASELINE',
  [
    {
      id: 'selection-not-admitted',
      run() {
        assert.throws(() =>
          nativeScenePhysics(
            {
              version: contract.selection,
              dimension: '2d',
              gravity: [0, -9.81],
              capacity: 256,
              layers: [
                { name: 'world', collidesWith: ['world'], restitution: 0.8 },
              ],
            },
            'game-project/6',
          ),
        );
        return { status: 'NOT_ADMITTED', target: contract.selection };
      },
    },
    {
      id: 'stay-not-implemented',
      run() {
        assert(
          !readFileSync(
            'crates/engine-runtime/src/native_execution/physics_tick.rs',
            'utf8',
          ).includes('"core:physics-contact-stay"'),
        );
        assert(
          readFileSync(
            'studio/compiler/native-scene-physics.ts',
            'utf8',
          ).includes('restitution: 0,'),
        );
        return {
          stay: 'NOT_IMPLEMENTED',
          authoredRestitution: 'NOT_ADMITTED',
          acceptance: 'NOT_RUN',
        };
      },
    },
  ],
  [
    'scripts/engine/check-r14-content-preflight.ts',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'studio/compiler/native-scene-physics.ts',
    'crates/engine-runtime/src/native_execution/physics_tick.rs',
    'crates/engine-runtime/src/native_execution/state.rs',
  ],
);
