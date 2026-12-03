import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-controller-morph', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-controller-morph/run-'));
const original = 'artifacts/engine-functional/R15/constraint-extraction/animation_morph.original.rs';
const files: string[] = [original];
const expected = [
  'two_target_cold_plan_matches_shared_legacy_and_independent_additive_normal_oracle',
  'seam_references_defaults_and_target_order_are_deterministic',
  'affine_part_transform_preserves_shared_direction_and_position_semantics',
  'cold_hash_version_count_target_delta_and_transform_negatives_reject',
  'unknown_weights_hash_late_corner_and_float_overflow_reject_without_input_mutation',
];
await runEngineGate('R15', 'r15-render-animation/1', 'controller-morph', 'INTERNAL_MORPH_PIPELINE_PARTIAL_NOT_ACCEPTED', [
  { id: 'cold-two-target1536corner-deformation-shared-legacy-parity-and-negative-admission', run() {
    const args = ['test', '--locked', '-p', 'ai-game-animation', '--lib', 'animation_morph::', '--', '--nocapture'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const raw = join(output, 'rust.json'); writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status,
      error: child.error?.message, stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n'); files.push(raw);
    assert(!child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
    assert.equal(cases.length, 5); assert(cases.every(c => c.status === 'ok'));
    assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => 'animation_morph::tests::' + id).sort());
    assert(child.stdout.includes('5 passed; 0 failed; 0 ignored;'));
    return { raw, cases, corners: 1536, targets: 2, weightRange: [-1, 1],
      scope: 'Cold indexed generic numerical corner plans. Host packing and influences unchanged; no selected host/GPU/performance qualification.' };
  } },
  { id: 'player-packing-adapter-preserves-original-morph-test-block-and-ignores', run() {
    const testBlock = (s: string) => s.slice(s.indexOf('#[cfg(test)]\nmod tests'));
    const old = readFileSync(original, 'utf8'); const current = readFileSync('crates/player/src/animation_morph.rs', 'utf8');
    assert(old.includes('#[cfg(test)]\nmod tests')); assert(current.includes('#[cfg(test)]\nmod tests'));
    assert.equal(testBlock(current), testBlock(old));
    assert(current.includes('impl ai_game_animation::animation_morph::MorphCorner for SkinVertex'));
    const ignored = [...testBlock(current).matchAll(/#\[ignore = "([^"]+)"\]/gu)].map(m => m[1]);
    assert.equal(ignored.length, 2);
    return { identities: ['animation_morph::tests::morph_part_transform_parity', 'animation_morph::tests::morph_corner_gpu_parity'],
      testBlock: 'EXACT_UNCHANGED', ignored, ignoredQualification: 'NOT_ACCEPTED' };
  } },
  { id: 'internal-cold-morph-does-not-install-full-selected-controller-or-pose-delivery', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { core: 'NUMERIC_TWO_TARGET_MORPH_IMPLEMENTED', compiler: 'CONTROLLER3_UNAVAILABLE', guest: 'UNAVAILABLE',
      studio: 'FULL_CONTROLLER_UNAVAILABLE', player: 'FULL_CONTROLLER_UNAVAILABLE', gpuSkinning: 'NOT_RUN', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-controller-morph.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-CONTROLLER-MORPH-CONTRACT.json', 'studio/compiler/native-animation.ts',
  ...nativeRuntimeEvidenceSources()], () => files);
