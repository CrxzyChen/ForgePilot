import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-committed-pose-port', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-committed-pose-port/run-'));
const files: string[] = [];
const expected = [
  'animation_pose_port_thirty_two_committed_actors_six_hundred_ticks_match_scalar_affine_oracle',
  'animation_pose_port_active_fade_layer_and_pending_event_memory_wire_restore_match_detached_outputs',
  'animation_pose_port_duplicate_unknown_stale_late_affine_overbudget_and_failed_session_reject_without_mutation',
  'animation_pose_port_limited_sources_unavailable_and_nonloop_attack_clamps_with_root_independence',
  'animation_pose_observation_identity_tick_retry_detached_output_and_close_are_exact',
];
await runEngineGate('R15', 'r15-render-animation/1', 'committed-pose-port', 'INTERNAL_COMMITTED_POSE_PORT_PARTIAL_NOT_ACCEPTED', [
  { id: 'actual-committed-controller-layer-affine-port-owns-results-and-preserves-authority', run() {
    const args = ['test', '--locked', '-p', 'ai-game-runtime', '--lib', 'native_program::animation_pose_port_tests::', '--', '--nocapture'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const raw = join(output, 'rust.json');
    writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status, error: child.error?.message,
      stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n'); files.push(raw);
    assert(!child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
    assert.equal(cases.length, 5); assert(cases.every(c => c.status === 'ok'));
    assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => 'native_program::animation_pose_port_tests::' + id).sort());
    assert(child.stdout.includes('5 passed; 0 failed; 0 ignored;'));
    return { raw, cases, actors: 32, ticks: 600, bonesPerActor: 16, nodesPerActor: 1,
      oracle: 'Independent scalar linear clip/fade/layer phases and nonuniform actor/socket affine composition',
      invariants: ['checkpoint unchanged','world work unchanged','physics work unchanged','source hash pinned','owned output edits isolated'],
      restore: 'COMPLETE_MEMORY_AND_SERIALIZED_WIRE_REGENERATE_IDENTICAL_DISPOSABLE_POSES',
      scope: 'Trusted host port only; no parent topology, material-sharing consumer, installed two-host delivery or performance qualification.' };
  } },
  { id: 'committed-pose-port-does-not-register-unfinished-selected-controller', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { engine: 'INTERNAL_HOST_POSE_PORT_IMPLEMENTED', compiler: 'CONTROLLER3_UNAVAILABLE', guest: 'NO_NEW_API',
      studio: 'CONTROLLER_HOST_CONSUMER_NOT_INSTALLED', player: 'CONTROLLER_HOST_CONSUMER_NOT_INSTALLED',
      constraintsMorph: 'SHARED_MATH_ONLY_NOT_INSTALLED_IN_PORT', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-committed-pose-port.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-COMMITTED-POSE-PORT-CONTRACT.json', 'studio/compiler/native-animation.ts',
  ...nativeRuntimeEvidenceSources()], () => files);
