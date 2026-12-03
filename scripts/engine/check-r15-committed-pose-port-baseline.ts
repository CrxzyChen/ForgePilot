import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate('R15', 'r15-render-animation/1', 'committed-pose-port-baseline', 'BASELINE', [{
  id: 'committed-pose-port-absent-before-host-adapter-construction', run() {
    const path = 'crates/engine-runtime/src/native_execution/animation_clock/presentation.rs';
    assert.equal(existsSync(path), false);
    const source = readFileSync('crates/engine-runtime/src/native_execution.rs', 'utf8')
      + readFileSync('crates/engine-runtime/src/native_execution/animation_clock.rs', 'utf8');
    assert(!source.includes('pub fn prepare_animation_poses'));
    return { port: 'NOT_IMPLEMENTED', method: 'prepare_animation_poses',
      scope: 'Static unavailable-port baseline only; not a runtime behavioral pass or functionality acceptance.' };
  },
}], ['scripts/engine/check-r15-committed-pose-port-baseline.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-COMMITTED-POSE-PORT-CONTRACT.json', 'crates/engine-runtime/src/native_execution.rs',
  'crates/engine-runtime/src/native_execution/animation_clock.rs', 'crates/engine-core/src/execution.rs']);
