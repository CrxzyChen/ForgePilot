import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const base = resolve('artifacts/r10-physics-checkpoint-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'Cargo.toml',
  'Cargo.lock',
  'crates/servers/physics/Cargo.toml',
  'crates/servers/physics/src/lib.rs',
  'crates/servers/physics/src/tests.rs',
  'crates/servers/physics/src/checkpoint.rs',
  'crates/servers/physics/src/events.rs',
  'crates/servers/physics/src/queries.rs',
  'crates/servers/physics/src/query_tests.rs',
  'crates/servers/physics/src/character.rs',
  'crates/servers/physics/src/character_tests.rs',
  'docs/testing/R10-PHYSICS-CHARACTER-v1.json',
  'docs/testing/R10-PHYSICS-QUERIES-v1.json',
  'docs/testing/R10-PHYSICS-EVENTS-v1.json',
  'docs/testing/R10-PHYSICS-CHECKPOINT-v1.json',
  'scripts/check-r10-physics-checkpoint.ts',
];
const hashes = () =>
  Object.fromEntries(
    files.map((file) => [
      file,
      createHash('sha256').update(readFileSync(file)).digest('hex'),
    ]),
  );
const sources = hashes();
const command = ['test', '--locked', '-p', 'ai-game-physics'];
try {
  const result = spawnSync('cargo', command, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 300000,
    maxBuffer: 16 * 1024 * 1024,
  });
  writeFileSync(
    join(output, 'tests.txt'),
    `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  );
  assert.equal(result.status, 0, String(result.error ?? result.stderr));
  assert.match(
    result.stdout,
    /test result: ok\. 21 passed; 0 failed; 0 ignored/u,
  );
  for (const name of [
    'checkpoint::tests::checkpoint_corruption_and_budget_are_rejected',
    'tests::two_dimensional_checkpoint_preserves_solver_continuation',
    'tests::three_dimensional_checkpoint_preserves_solver_continuation',
    'tests::dimension_mismatch_does_not_mutate_live_world',
    'tests::two_dimensional_semantic_events_restore_and_reuse',
    'tests::three_dimensional_semantic_events_restore_and_reuse',
    'tests::event_overflow_quarantines_world_until_replaced',
    'tests::retired_identity_budget_is_atomic_and_reclaimed_after_step',
    'query_tests::two_dimensional_query_visibility_filtering_and_recovery',
    'query_tests::three_dimensional_query_visibility_filtering_and_recovery',
    'query_tests::two_dimensional_query_rejections',
    'query_tests::three_dimensional_query_rejections',
    'character_tests::character_wall_slide_ground_departure_filters_and_restore',
    'character_tests::character_climbable_and_blocked_slopes_through_pose_commands',
    'character_tests::character_rejects_unsupported_configuration_without_mutation',
    'character_tests::two_dimensional_pose_atomicity_and_query_visibility',
    'character_tests::three_dimensional_pose_atomicity_and_query_visibility',
  ])
    assert(
      result.stdout.includes(`test ${name} ... ok`),
      `Missing executed test ${name}`,
    );
  assert.deepEqual(hashes(), sources, 'Sources changed during verification');
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: 'r10-physics-checkpoint/1',
        status: 'PASS',
        sources,
        command: ['cargo', ...command],
        passed: 21,
        ignored: 0,
        scope:
          'Engine-issued 2D/3D checkpoints, events, queries, poses, 3D character motion and adapter regressions',
        notCovered: [
          'untrusted persisted codec admission',
          'SDK/Tick transaction integration',
          'Studio/Player physics consumption',
          'performance qualification',
        ],
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ status: 'PASS', output }));
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        status: 'FAIL',
        sources,
        command: ['cargo', ...command],
        error: String(error),
      },
      null,
      2,
    ),
  );
  throw error;
}
