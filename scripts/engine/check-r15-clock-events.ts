import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-clock-events', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-clock-events/run-'));
const files: string[] = [];
const coreCases = [
  'coincident_boundary_markers_have_stable_distinct_semantic_identity',
  'pause_seek_resume_and_serialized_cursor_do_not_replay_delivered_events',
  'schema_unknown_clip_revision_epoch_and_precision_fail_closed',
  'global_budget_and_late_actor_failure_leave_every_supplied_cursor_unchanged',
  'thirty_two_independent_timelines_emit_each_marker_once_in_loop_order',
  'indexed_intervals_match_exhaustive_marker_enumeration_for_fractional_clocks',
];
const runtimeCases = [
  'animation_events_thirty_two_clocks_commit_next_callback_and_checkpoint_without_duplication',
  'animation_events_scalar_controls_pause_speed_seek_and_play_preserve_committed_visibility',
  'animation_events_guest_failure_and_shared_mailbox_overflow_roll_back_cursor_components_and_state',
  'animation_events_source_admission_and_cursor_write_permissions_fail_closed',
  'animation_events_restore_rejects_forged_missing_duplicate_or_reordered_engine_markers',
  'animation_events_complete_two_and_three_dimensional_solver_save_restores_pending_mailbox',
];
const originalClockCases = [
  'animation_clock_failed_tick_discards_commands_and_state',
  'animation_clock_permissions_scope_budget_and_invalid_commands',
  'animation_clock_source_requires_exact_binding_and_valid_project_revision',
  'animation_clock_static_skins_are_source_owned_and_restore_is_fail_closed',
  'animation_clock_controls_checkpoint_continuation_and_source_identity',
];
function check(name: string, crate: string, filter: string, expected: string[]) {
  const args = ['test', '--locked', '-p', crate, '--lib', filter, '--', '--nocapture'];
  const child = spawnSync('cargo', args, {
    encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024,
  });
  const path = join(output, name + '.json');
  writeFileSync(path, JSON.stringify({ command: ['cargo', ...args], exit: child.status,
    error: child.error?.message, stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n');
  files.push(path);
  assert(!child.error);
  assert.equal(child.status, 0, child.stdout + child.stderr);
  const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
  assert.equal(cases.length, expected.length);
  assert(cases.every(c => c.status === 'ok'));
  assert.deepEqual(cases.map(c => c.id.split('::').at(-1)).sort(), [...expected].sort());
  assert(child.stdout.includes(`${expected.length} passed; 0 failed; 0 ignored;`));
  return { raw: path, cases, scope: 'Unignored debug numerical/transaction tests; no frame or performance qualification.' };
}

await runEngineGate('R15', 'r15-render-animation/1', 'clock-events', 'INTERNAL_CLOCK_EVENTS_PARTIAL_NOT_ACCEPTED', [
  { id: 'bounded-indexed-marker-core-with-thirty-two-independent-actors', run: () => check('core', 'ai-game-animation', 'controller_events', coreCases) },
  { id: 'runtime-sdk-controls-atomic-mailbox-complete-physics-save-and-hostile-restore', run: () => check('runtime', 'ai-game-runtime', 'animation_events', runtimeCases) },
  { id: 'original-clock1-clock2-identities-and-assertions-preserved', run: () => check('original-clocks', 'ai-game-runtime', 'native_program::animation_clock_tests::', originalClockCases) },
  { id: 'selected-controller3-remains-unavailable-until-full-capability-delivery', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3',
      source: 'animations/clocks.json', skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (error: unknown) => (error as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { engine: 'INTERNAL_CLOCK_EVENTS_IMPLEMENTED', compiler: 'NOT_IMPLEMENTED_UNAVAILABLE',
      guest: 'EXISTING_CONTROLS_ONLY_INTERNAL_PROGRAM_TESTED', studio: 'NOT_IMPLEMENTED', player: 'NOT_IMPLEMENTED',
      controllerBlendSocketRootIkRetargetMorph: 'NOT_IMPLEMENTED', parentP82_02: 'NOT_RUN' };
  } },
], [
  'scripts/engine/check-r15-clock-events.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-CONTROLLER-EVENT-CONTRACT.json', 'docs/design/R15-CLOCK-EVENT-RUNTIME-CONTRACT.json',
  'docs/design/R15-RENDER-ANIMATION-CONTRACT.json', 'studio/compiler/native-animation.ts',
  ...nativeRuntimeEvidenceSources(),
], () => files);
