import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate('R15', 'r15-render-animation/1', 'action-runtime-baseline', 'BASELINE', [{
  id: 'clock6-action-layer-source-unavailable-before-runtime-installation', run() {
    assert.equal(existsSync('crates/engine-runtime/src/native_execution/animation_clock/actions.rs'), false);
    const source = JSON.parse(readFileSync('fixtures/engine/runtime/animation-clock-source.json', 'utf8'));
    source.animation.version = 'native-animation-clocks/6'; source.animation.actions = { definition: {}, bindings: [] };
    const child = spawnSync('target/debug/game-runtime.exe', [], { input: JSON.stringify({ protocol: 'native-session/6', command: source }) + '\n',
      encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024 });
    assert(!child.error); assert.equal(child.status, 0);
    const response = JSON.parse(child.stdout.trim());
    assert.equal(response.ok, false); assert.equal(response.error.code, 'SDK_REQUEST_INVALID');
    assert.match(response.error.detail, /unknown field.*actions/u);
    return { source, response, stderr: child.stderr, status: 'NOT_IMPLEMENTED_UNAVAILABLE', scope: 'Immutable action source rejection, no functionality acceptance.' };
  },
}], ['scripts/engine/check-r15-action-runtime-baseline.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-ACTION-RUNTIME-CONTRACT.json', 'docs/design/R15-ROOT-RUNTIME-CONTRACT.json',
  'fixtures/engine/runtime/animation-clock-source.json', 'target/debug/game-runtime.exe',
  'crates/engine-runtime/src/native_execution/animation_clock.rs']);
