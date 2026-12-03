import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-root-runtime', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-root-runtime/run-'));
const files: string[] = [];
const expected = [
  'animation_roots_thirty_two_controllers_pause_speed_obstruction_orientation_and_complete_save',
  'animation_roots_guest_parameter_mailbox_and_ordinary_writer_fail_before_solver',
  'animation_roots_source_sets_hashes_body_kind_catalog_and_root_write_ownership_reject',
  'animation_roots_complete_restore_rejects_forged_consumption_receipts_without_replay',
];
await runEngineGate('R15', 'r15-render-animation/1', 'root-runtime', 'INTERNAL_SOURCE_ROOT_RUNTIME_PARTIAL_NOT_ACCEPTED', [
  { id: 'clock5-real-guest-post-success-roots-capsule-solver-and-complete-memory-wire-restore', run() {
    const args = ['test', '--locked', '-p', 'ai-game-runtime', '--lib', 'native_program::animation_root_tests::', '--', '--nocapture'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const raw = join(output, 'rust.json'); writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status,
      error: child.error?.message, stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n'); files.push(raw);
    assert(!child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
    assert.equal(cases.length, 4); assert(cases.every(c => c.status === 'ok'));
    assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => 'native_program::animation_root_tests::' + id).sort());
    assert(child.stdout.includes('4 passed; 0 failed; 0 ignored;'));
    return { raw, cases, actors: 32, ticks: 180, solverSteps: 180, commandsApplied: 5760, collisionQueries: 5760,
      source: 'INTERNAL_CLOCK5_COMPONENT_AUTHORITATIVE_PHYSICS3', rootPreparation: 'AFTER_GUEST_SUCCESS_BEFORE_SOLVER',
      restore: 'COMPLETE_COMPONENT_CONTROLLER_EVENT_ROOT_AND_SOLVER_MEMORY_AND_SERIALIZED_WIRE',
      scope: 'Neutral internal locomotion/walk-marker fixture. Not parent action/controller3/topology/material-sharing/host/performance qualification.' };
  } },
  { id: 'source-root-runtime-does-not-install-full-project-controller-or-action-layer', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { engine: 'INTERNAL_SOURCE_ROOT_AND_COMPLETE_PHYSICS_SAVE_IMPLEMENTED', compiler: 'CONTROLLER3_UNAVAILABLE',
      guest: 'EXISTING_PARAMETER_AND_TIME_CONTROLS_TESTED_ON_INTERNAL_PROGRAM', studio: 'FULL_CONTROLLER_UNAVAILABLE',
      player: 'FULL_CONTROLLER_UNAVAILABLE', actionPlaySeek: 'UNAVAILABLE_ON_CLOCK5',
      socketConstraintMorphPresentation: 'NOT_INSTALLED', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-root-runtime.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-ROOT-RUNTIME-CONTRACT.json', 'docs/design/R15-ROOT-SOLVER-PORT-CONTRACT.json',
  'docs/design/R15-CONTROLLER-POSE-CONTRACT.json', 'studio/compiler/native-animation.ts',
  ...nativeRuntimeEvidenceSources()], () => files);
