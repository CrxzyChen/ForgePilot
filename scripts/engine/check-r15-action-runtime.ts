import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-action-runtime', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-action-runtime/run-'));
const files: string[] = [];
const expected = [
  'animation_actions_full_six_hundred_tick_schedule_independent_roots_events_and_complete_restore',
  'animation_actions_callback_order_paused_play_seek_and_no_replay_preserve_global_time',
  'animation_actions_unsupported_controls_ownership_command_budget_and_guest_failure_reject',
  'animation_actions_source_definition_keys_hashes_state_and_missing_actor_negatives_reject',
  'animation_actions_pending_markers_and_forged_state_restore_fail_closed_without_root_replay',
  'animation_actions_base_graph_changes_keep_attack_epoch_and_independent_root_fades',
  'animation_actions_late_actor_phase_overflow_rolls_back_all_prepared_intents_before_solver',
];
await runEngineGate('R15', 'r15-render-animation/1', 'action-runtime', 'INTERNAL_ACTION_RUNTIME_PARTIAL_NOT_ACCEPTED', [
  { id: 'clock6-ordered-actions-independent-base-roots-events-and-complete-restore', run() {
    const args = ['test', '--locked', '-p', 'ai-game-runtime', '--lib', 'native_program::animation_action_tests::', '--', '--nocapture'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const raw = join(output, 'rust.json');
    writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status, error: child.error?.message,
      stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n'); files.push(raw);
    assert(!child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
    assert.equal(cases.length, 7); assert(cases.every(c => c.status === 'ok'));
    assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => 'native_program::animation_action_tests::' + id).sort());
    assert(child.stdout.includes('7 passed; 0 failed; 0 ignored;'));
    return { raw, cases, actors: 32, ticks: 600, solverSteps: 600, commandsApplied: 19200, markers: 217,
      source: 'INTERNAL_CLOCK6_COMPONENT_AUTHORITATIVE_PHYSICS3',
      restore: 'COMPLETE_COMPONENT_CONTROLLER_ACTION_EVENT_ROOT_AND_SOLVER_MEMORY_AND_SERIALIZED_WIRE',
      scope: 'Headless action schedule and negative cases. No parent topology/material-sharing/host/frame qualification.' };
  } },
  { id: 'internal-action-runtime-does-not-install-selected-full-controller', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { engine: 'INTERNAL_ACTION_TIME_ROOT_EVENT_AND_COMPLETE_SAVE_IMPLEMENTED', compiler: 'CONTROLLER3_UNAVAILABLE',
      guest: 'EXISTING_PLAY_SEEK_PARAMETER_AND_TIME_CONTROLS_INTERNAL_PROGRAM_TESTED', studio: 'FULL_CONTROLLER_UNAVAILABLE',
      player: 'FULL_CONTROLLER_UNAVAILABLE', poseConstraintMorphSocketDelivery: 'NOT_INSTALLED', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-action-runtime.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-ACTION-RUNTIME-CONTRACT.json', 'docs/design/R15-ROOT-RUNTIME-CONTRACT.json',
  'studio/compiler/native-animation.ts', ...nativeRuntimeEvidenceSources()], () => files);
