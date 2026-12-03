import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r15-motion-controller', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-motion-controller/run-'));
const files: string[] = [];
function check(group: string, expected: string[]) {
  // Cargo filters are substrings: explicitly exclude locomotion_controller
  // when selecting motion_controller to retain the exact five case identities.
  const args = ['test', '--locked', '-p', 'ai-game-animation', '--lib', `${group}::`, '--',
    ...(group === 'motion_controller' ? ['--skip', 'locomotion_controller::'] : []), '--nocapture'];
  const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true,
    timeout: 120000, maxBuffer: 8 * 1024 * 1024 });
  const raw = join(output, group + '.json');
  writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status,
    error: child.error?.message, stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n');
  files.push(raw);
  assert(!child.error);
  assert.equal(child.status, 0, child.stdout + child.stderr);
  const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
  assert.equal(cases.length, expected.length);
  assert(cases.every(c => c.status === 'ok'));
  assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => `${group}::tests::${id}`).sort());
  assert(child.stdout.includes(`${expected.length} passed; 0 failed; 0 ignored;`));
  return { raw, cases, scope: 'Pure scalar time/graph composition only; no installed runtime controller or host/frame qualification.' };
}
await runEngineGate('R15', 'r15-render-animation/1', 'motion-controller', 'INTERNAL_MOTION_CONTROLLER_PARTIAL_NOT_ACCEPTED', [
  { id: 'anchored-controller-time-pause-speed-precision-save-and-batch', run: () => check('controller_time', [
    'thirty_two_independent_controller_times_pause_and_speed_without_material_decisions',
    'pause_resume_half_speed_and_save_hold_fade_until_fifteen_animation_ticks',
    'anchored_rational_time_matches_existing_instance_without_recurring_fractional_drift',
    'global_control_overflow_duplicate_actor_and_late_failure_leave_all_times_unchanged',
    'malformed_saved_time_reverse_ticks_overflow_and_positive_speed_precision_fail_closed',
  ]) },
  { id: 'pause-aware-state-machine-scalar-streams-active-fade-save-and-atomic-batch', run: () => check('motion_controller', [
    'fade_holds_while_paused_and_half_speed_advances_both_clip_streams',
    'thirty_two_independent_actors_prepare_one_scalar_decision_each',
    'active_fade_serialization_restores_exact_continuation_and_rejects_forged_state',
    'completing_fade_publishes_target_before_next_callback_reversal',
    'late_actor_failure_and_shared_limits_reject_without_mutating_supplied_states',
  ]) },
  { id: 'pure-composition-does-not-grant-full-selected-controller', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { core: 'IMPLEMENTED_INTERNAL', runtimeController: 'NOT_IMPLEMENTED', compiler: 'UNAVAILABLE',
      guest: 'UNAVAILABLE', studio: 'UNAVAILABLE', player: 'UNAVAILABLE', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-motion-controller.ts', 'scripts/engine/evidence.ts',
  'docs/design/R15-CONTROLLER-TIME-CONTRACT.json', 'docs/design/R15-MOTION-CONTROLLER-CONTRACT.json',
  'docs/design/R15-LOCOMOTION-CONTROLLER-CONTRACT.json', 'studio/compiler/native-animation.ts',
  ...nativeRuntimeEvidenceSources()], () => files);
