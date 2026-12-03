import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-pose', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-controller-pose/run-'));
const files: string[] = [];
const expected = [
  'sixteen_bone_crossfade_upper_mask_and_affine_socket_preserve_actor_transform',
  'root_intervals_remain_continuous_across_loops_pause_and_reverse_crossfade',
  'thirty_two_independent_actor_streams_prepare_one_detached_pose_each',
  'cold_source_hash_schema_hierarchy_mask_channel_and_socket_negatives_reject',
  'invalid_phase_affine_weight_and_late_actor_reject_atomic_preparation',
];
await runEngineGate('R15', 'r15-render-animation/1', 'controller-pose', 'INTERNAL_POSE_PIPELINE_PARTIAL_NOT_ACCEPTED', [
  { id: 'bounded-sixteen-bone-shared-math-mask-affine-socket-root-interval-and-negative-admission', run() {
    const args = ['test', '--locked', '-p', 'ai-game-animation', '--lib', 'controller_pose::', '--', '--nocapture'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
    const raw = join(output, 'rust.json'); writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status,
      error: child.error?.message, stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n'); files.push(raw);
    assert(!child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
    assert.equal(cases.length, 5); assert(cases.every(c => c.status === 'ok'));
    assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => 'controller_pose::tests::' + id).sort());
    assert(child.stdout.includes('5 passed; 0 failed; 0 ignored;'));
    return { raw, cases, actors: 32, bones: 16, layerWeight: 0.5, root: 'HORIZONTAL_INTERVAL_MATH_ONLY', socket: 'FULL_AFFINE_NUMERIC_ONLY',
      scope: 'One prepared result per unique actor input; not measured material draw sharing, solver consumption or GPU/host performance.' };
  } },
  { id: 'pure-pose-output-does-not-install-full-selected-controller-or-root-solver', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { core: 'NUMERIC_POSE_MASK_SOCKET_ROOT_INTERVAL_IMPLEMENTED', runtimePoseAdapter: 'NOT_IMPLEMENTED',
      rootSolver: 'INTERNAL_CLOCK5_ROOT_ONLY_TESTED_SEPARATELY', ikRetargetMorph: 'SHARED_INTERNAL_PROFILES_TESTED_SEPARATELY_NOT_SELECTED_HOST', compiler: 'CONTROLLER3_UNAVAILABLE',
      guest: 'UNAVAILABLE', studio: 'UNAVAILABLE', player: 'UNAVAILABLE', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-controller-pose.ts', 'scripts/engine/evidence.ts', 'docs/design/R15-CONTROLLER-POSE-CONTRACT.json',
  'docs/design/R15-RENDER-ANIMATION-CONTRACT.json', 'studio/compiler/native-animation.ts', ...nativeRuntimeEvidenceSources()], () => files);
