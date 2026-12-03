import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';

await runEngineGate('R15', 'r15-render-animation/1', 'clock-event-runtime-baseline', 'BASELINE', [{
  id: 'native-clock3-event-source-is-rejected-before-runtime-integration',
  run() {
    const source = JSON.parse(readFileSync('fixtures/engine/runtime/animation-clock-source.json', 'utf8'));
    source.animation.version = 'native-animation-clocks/3';
    source.animation.events = {
      definition: { version: 'native-animation-events/1', clips: [{ id: 'clip:move', durationTicks: 60, markers: [{ id: 'animation-event:hit', tick: 15 }] }] },
      bindings: [{ instance: 'animation-instance:a', key: { object: 'actor:a', component: 'instance:events' } }],
    };
    const child = spawnSync('target/debug/game-runtime.exe', [], {
      input: JSON.stringify({ protocol: 'native-session/6', command: source }) + '\n',
      encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024,
    });
    assert(!child.error);
    assert.equal(child.status, 0);
    const response = JSON.parse(child.stdout.trim());
    assert.equal(response.ok, false);
    assert.equal(response.error.code, 'SDK_REQUEST_INVALID');
    assert.match(response.error.detail, /unknown field.*events/u);
    return { featureStatus: 'NOT_IMPLEMENTED_UNAVAILABLE', source, response, exitCode: child.status, stderr: child.stderr };
  },
}], [
  'scripts/engine/check-r15-clock-event-runtime-baseline.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-CLOCK-EVENT-RUNTIME-CONTRACT.json', 'docs/design/R15-CONTROLLER-EVENT-CONTRACT.json',
  'fixtures/engine/runtime/animation-clock-source.json', 'target/debug/game-runtime.exe',
  'crates/engine-runtime/src/native_execution/animation_clock.rs',
  'crates/engine-runtime/src/native_execution/state.rs', 'crates/engine-runtime/src/native_execution/checkpoint.rs',
]);
