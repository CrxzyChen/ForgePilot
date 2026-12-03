import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { nativeAnimationSelection } from '../../studio/compiler/native-animation.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { runEngineGate } from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-root-solver-port', { recursive: true });
const output = mkdtempSync(resolve('artifacts/engine-functional/r15-root-solver-port/run-'));
const files: string[] = [];
const expected = [
  'thirty_two_root_channel_deltas_reach_solver_once_and_obstruction_stops_only_one_actor',
  'ordinary_character_writer_and_duplicate_root_consumer_conflict_before_motion',
  'invalid_late_root_actor_tick_and_command_budgets_preserve_staged_state',
  'failed_guest_discards_root_intents_without_solver_step',
];
await runEngineGate('R15', 'r15-render-animation/1', 'root-solver-port', 'INTERNAL_ROOT_SOLVER_PORT_PARTIAL_NOT_ACCEPTED', [
  { id: 'actual-root-channel-to-resident-capsule-solver-once-collision-conflicts-and-atomic-staging', run() {
    const args = ['test', '--locked', '-p', 'ai-game-runtime', '--lib', 'root_motion_tests::', '--', '--nocapture'];
    const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
    const raw = join(output, 'rust.json'); writeFileSync(raw, JSON.stringify({ command: ['cargo', ...args], exit: child.status,
      error: child.error?.message, stdout: child.stdout, stderr: child.stderr, expected }, null, 2) + '\n'); files.push(raw);
    assert(!child.error); assert.equal(child.status, 0, child.stdout + child.stderr);
    const cases = [...child.stdout.matchAll(/^test (\S+) \.\.\. (\S+)$/gmu)].map(m => ({ id: m[1], status: m[2] }));
    assert.equal(cases.length, 4); assert(cases.every(c => c.status === 'ok'));
    assert.deepEqual(cases.map(c => c.id).sort(), expected.map(id => 'native_execution::physics_tick::tests::root_motion_tests::' + id).sort());
    assert(child.stdout.includes('4 passed; 0 failed; 0 ignored;'));
    return { raw, cases, actors: 32, ticks: 180, commandsApplied: 5760, solverSteps: 180, collisionQueries: 5760,
      scope: 'Trusted internal prepared port with actual capsules/solver. Roots staged before guest in this fixture; full adapter must prepare them after guest success. Not full parent topology/controller source/root-state save/host/performance qualification.' };
  } },
  { id: 'trusted-root-port-does-not-admit-full-controller-or-authoritative-root-source', run() {
    assert.throws(() => nativeAnimationSelection({ version: 'native-scene-animation/3', source: 'animations/clocks.json',
      skins: 'animations/skins.json', controllers: 'animations/controllers.json' }, 'game-project/9'),
    (e: unknown) => (e as { code: string }).code === 'NATIVE_ANIMATION_INVALID');
    return { runtimePort: 'INTERNAL_TRUSTED_ROOT_STAGING_IMPLEMENTED', nativeProgramRootSource: 'INTERNAL_CLOCK5_INSTALLED_TESTED_SEPARATELY',
      automaticControllerConsumption: 'INTERNAL_CLOCK5_LOCOMOTION_ONLY', completeRootCheckpoint: 'INTERNAL_CLOCK5_TESTED_SEPARATELY', compiler: 'CONTROLLER3_UNAVAILABLE',
      guest: 'UNAVAILABLE', studio: 'UNAVAILABLE', player: 'UNAVAILABLE', parentP82_02: 'NOT_RUN' };
  } },
], ['scripts/engine/check-r15-root-solver-port.ts', 'scripts/engine/evidence.ts', 'docs/design/R15-ROOT-SOLVER-PORT-CONTRACT.json',
  'docs/design/R15-CONTROLLER-POSE-CONTRACT.json', 'studio/compiler/native-animation.ts', ...nativeRuntimeEvidenceSources()], () => files);
