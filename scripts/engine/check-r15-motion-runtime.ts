import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-motion-runtime', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-motion-runtime/run-'));
const files: string[] = [];
const expected = [
  'animation_controller_thirty_two_guest_parameters_pause_half_speed_and_complete_checkpoint',
  'animation_controller_state_ownership_parameters_permissions_and_unsupported_controls',
  'animation_controller_late_parameter_and_mailbox_failure_roll_back_all_actor_state',
  'animation_controller_source_admission_budgets_alias_catalog_and_state_sets_fail_closed',
  'animation_controller_restore_rejects_foreign_hash_time_parameters_fades_and_clock',
  'animation_controller_fractional_speed_clip_changes_and_controls_restore_without_time_drift',
];
await runEngineGate('R15', 'r15-render-animation/1', 'motion-runtime', 'INTERNAL_LOCOMOTION_RUNTIME_PARTIAL_NOT_ACCEPTED', [
  { id: 'source-selected-runtime-controller-real-guest-parameters-save-mailbox-and-failure', run() {
    const args = ['test', '--locked', '-p', 'ai-game-runtime', '--lib', 'native_program::animation_controller_tests::', '--', '--nocapture'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const raw = join(output, 'rust.json');
    writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status, error: child.error?.message,
      stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n'); files.push(raw);
    assert(!child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
    assert.equal(cases.length, expected.length); assert(cases.every(c => c.status === 'ok'));
    assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => 'native_program::animation_controller_tests::' + id).sort());
    assert(child.stdout.includes('6 passed; 0 failed; 0 ignored;'));
    return { raw, cases, actors: 32, pendingMarkersAtSerializedSave: 31, effectiveFadeTicks: 15,
      scope: 'Internal clock4 locomotion source only. Neutral walk markers differ from the full parent attack-only fixture. No host pose/root/action/performance qualification.' };
  } },
  { id: 'limited-runtime-source-does-not-admit-full-controller-project', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { runtime: 'INTERNAL_LOCOMOTION_PARAMETER_PAUSE_SPEED_IMPLEMENTED', actionPlaySeek: 'EXPLICITLY_UNAVAILABLE_ON_CLOCK4',
      compiler: 'CONTROLLER3_UNAVAILABLE', guest: 'EXISTING_PARAMETER_WRITES_AND_PAUSE_SPEED_INTERNAL_PROGRAM_TESTED',
      studio: 'NOT_IMPLEMENTED', player: 'NOT_IMPLEMENTED', rootLayerSocketIkRetargetMorph: 'NOT_IMPLEMENTED', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-motion-runtime.ts', 'scripts/engine/evidence.ts', 'docs/design/R15-MOTION-RUNTIME-CONTRACT.json',
  'docs/design/R15-MOTION-CONTROLLER-CONTRACT.json', 'docs/design/R15-CONTROLLER-TIME-CONTRACT.json',
  'docs/design/R15-CLOCK-EVENT-RUNTIME-CONTRACT.json', 'studio/compiler/native-animation.ts', ...nativeRuntimeEvidenceSources()], () => files);
