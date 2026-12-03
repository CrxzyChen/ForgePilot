import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-constraints', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-controller-constraints/run-'));
const snapshots = ['animation_ik', 'animation_retarget'].map(name =>
  `artifacts/engine-functional/R15/constraint-extraction/${name}.original.rs`);
const files: string[] = [...snapshots];
const expected = [
  'analytic_geometry_reaches_clamps_and_falls_back_without_iterations',
  'sixteen_bone_profile_weighted_ik_and_explicit_mapping_preserve_inputs',
  'retarget_bind_orientation_parent_scale_and_translation_scale_match_explicit_oracle',
  'cold_profile_versions_hashes_mapping_chain_scale_and_runtime_targets_reject',
  'constrained_pose_derives_receiver_socket_after_ik_and_retains_node_and_source_root',
  'thirty_two_actor_targets_and_late_failure_use_detached_bounded_batch',
];
await runEngineGate('R15', 'r15-render-animation/1', 'controller-constraints', 'INTERNAL_CONSTRAINT_PIPELINE_PARTIAL_NOT_ACCEPTED', [
  { id: 'source-bound-sixteen-bone-retarget-analytic-ik-affine-socket-and-bounded-atomic-batch', run() {
    const args = ['test', '--locked', '-p', 'ai-game-animation', '--lib', 'controller_constraints::', '--', '--nocapture'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const raw = join(output, 'rust.json'); writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status,
      error: child.error?.message, stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n'); files.push(raw);
    assert(!child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
    assert.equal(cases.length, 6); assert(cases.every(c => c.status === 'ok'));
    assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => 'controller_constraints::tests::' + id).sort());
    assert(child.stdout.includes('6 passed; 0 failed; 0 ignored;'));
    return { raw, cases, actors: 32, bones: 16, chainsPerActor: 1,
      scope: 'Shared numerical pipeline only. Profile and pose hashes caller-verified cold; target/pole local to actor. No host frame/performance or automatic runtime installation.' };
  } },
  { id: 'original-player-fixture-test-blocks-and-explicit-ignores-remain-exact', run() {
    const identities = ['animation_ik::tests::shared_parity', 'animation_retarget::tests::shared_parity'];
    for (const [index, name] of ['animation_ik', 'animation_retarget'].entries()) {
      const original = readFileSync(snapshots[index]!, 'utf8');
      const current = readFileSync(`crates/player/src/${name}.rs`, 'utf8');
      const testBlock = (s: string) => s.slice(s.indexOf('#[cfg(test)]\nmod tests'));
      assert(original.includes('#[cfg(test)]\nmod tests')); assert(current.includes('#[cfg(test)]\nmod tests'));
      assert.equal(testBlock(current), testBlock(original));
      assert(current.includes(`pub use ai_game_animation::${name}::*;`));
      assert(testBlock(current).includes('#[ignore = "requires shared'));
    }
    return { identities, originalTestBlocks: 'EXACT_UNCHANGED', ignoredQualification: 'NOT_ACCEPTED' };
  } },
  { id: 'internal-constraints-do-not-admit-selected-full-controller-or-morph', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { core: 'NUMERIC_RETARGET_IK_SOCKET_IMPLEMENTED', morph: 'SHARED_COLD_MORPH_TESTED_SEPARATELY_NOT_SELECTED_HOST',
      compiler: 'CONTROLLER3_UNAVAILABLE', guest: 'UNAVAILABLE', studio: 'UNAVAILABLE', player: 'FULL_CONTROLLER_UNAVAILABLE',
      rootCheckpoint: 'INTERNAL_CLOCK5_TESTED_SEPARATELY', materialSharing: 'NOT_RUN', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-controller-constraints.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-CONTROLLER-CONSTRAINTS-CONTRACT.json', 'studio/compiler/native-animation.ts',
  ...nativeRuntimeEvidenceSources()], () => files);
