import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { runEngineGate } from './evidence.ts';
await runEngineGate('R15', 'r15-render-animation/1', 'pose-observation-baseline', 'BASELINE', [{
  id: 'pose-observation-command-rejected-by-real-pre-adapter-transport', run() {
    assert.equal(existsSync('crates/engine-runtime/src/native_session/animation_observation.rs'), false);
    const command = { protocol: 'native-session/6', command: { op: 'observe_animation_poses', request: {
      version: 'native-animation-pose-observation/1', session: 'session:fixture', revision: '0'.repeat(64), expected_tick: 0, actors: [],
    } } };
    const child = spawnSync('target/debug/game-runtime.exe', [], { input: JSON.stringify(command) + '\n',
      encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 1024 * 1024 });
    assert(!child.error); assert.equal(child.status, 0);
    const response = JSON.parse(child.stdout.trim()); assert.equal(response.ok, false);
    assert.equal(response.error.code, 'SDK_REQUEST_INVALID'); assert.match(response.error.detail, /unknown variant.*observe_animation_poses/u);
    return { command, response, scope: 'Immutable actual transport rejection before adapter construction.' };
  },
}], ['scripts/engine/check-r15-pose-observation-baseline.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-POSE-OBSERVATION-CONTRACT.json', 'target/debug/game-runtime.exe',
  'crates/engine-runtime/src/bin/game-runtime.rs', 'crates/engine-runtime/src/native_session.rs']);
