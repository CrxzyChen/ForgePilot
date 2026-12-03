import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
const sourcePolicy = process.argv.includes('--source-policy');
const physicsTick = process.argv.includes('--physics-tick');
const restoreAuthority = process.argv.includes('--restore-authority');
const authority = process.argv.includes('--authority') || restoreAuthority;
const label = physicsTick
  ? 'r10-physics-tick'
  : sourcePolicy
    ? 'r10-engine-policy-source'
    : restoreAuthority
      ? 'r10-engine-authority-restore'
      : authority
        ? 'r10-engine-write-authority'
        : 'r10-physics-writeback';
const suite = physicsTick
  ? 'physics_tick'
  : sourcePolicy
    ? 'source_policy'
    : authority
      ? 'engine_write'
      : 'physics_write';
const base = resolve(`artifacts/${label}-v1`);
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'Cargo.toml',
  'Cargo.lock',
  'crates/servers/physics/Cargo.toml',
  'crates/engine-runtime/Cargo.toml',
  'docs/testing/R10-PHYSICS-WRITEBACK-v1.json',
  'docs/testing/R10-ENGINE-WRITE-AUTHORITY-v1.json',
  'docs/testing/R10-ENGINE-AUTHORITY-RESTORE-v1.json',
  'docs/testing/R10-ENGINE-POLICY-SOURCE-v1.json',
  'docs/testing/R10-PHYSICS-TICK-v1.json',
  'docs/testing/R10-PHYSICS-SOURCE-v1.json',
  'fixtures/engine/runtime/physics-source.json',
  'fixtures/engine/runtime/engine-policy-source.json',
  'scripts/check-r10-physics-writeback.ts',
  ...['crates/servers/physics/src', 'crates/engine-runtime/src'].flatMap((dir) =>
    readdirSync(dir, { recursive: true })
      .filter(
        (file): file is string =>
          typeof file === 'string' && /\.(rs|js)$/u.test(file),
      )
      .map((file) => join(dir, file)),
  ),
];
const hashes = () =>
  Object.fromEntries(
    files.map((file) => [
      file,
      createHash('sha256').update(readFileSync(file)).digest('hex'),
    ]),
  );
const sources = hashes();
const full = process.argv.includes('--full');
const args = [
  'test',
  '--locked',
  '-p',
  'ai-game-runtime',
  '--lib',
  ...(full ? [] : [suite]),
];
try {
  const result = spawnSync('cargo', args, {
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
  const summary = result.stdout.match(
    /test result: ok\. (\d+) passed; 0 failed; (\d+) ignored/u,
  );
  assert(summary);
  assert.equal(
    Number(summary[1]),
    full ? 189 : physicsTick ? 6 : sourcePolicy ? 2 : authority ? 7 : 5,
  );
  assert.equal(Number(summary[2]), full ? 6 : 0);
  const names = physicsTick
    ? [
        'physics_tick_two_and_three_match_resident_solver_and_previous_pose_visibility',
        'physics_tick_failures_rollback_and_refuse_incomplete_saves',
        'physics_tick_admission_binds_source_and_rejects_invalid_attachment',
        'physics_tick_contact_events_arrive_next_tick_and_overflow_rolls_back',
        'physics_tick_batches_more_than_256_outputs_without_reinsertion',
        'physics_tick_cancellation_before_and_during_engine_phase_never_commits',
      ]
    : sourcePolicy
      ? [
          'source_policy_restores_all_declared_models_and_continues',
          'source_policy_strict_admission_and_empty_compatibility',
        ]
      : authority
        ? [
            'guest_cannot_bypass_engine_ownership_through_value_enable_or_structure',
            'engine_scope_keeps_schema_limits_and_tick_rollback',
            'engine_ownership_is_cold_revision_bound_and_not_erased_by_graph_install',
            'protected_descendants_block_physical_metadata_changes_but_allow_rename',
            'quickjs_guest_reads_owned_components_but_cannot_write_or_restore_without_policy',
            'engine_owned_checkpoint_restores_all_models_and_continues',
            'ownership_restore_rejects_changed_source_missing_records_and_checkpoint_policy_injection',
          ]
        : [
            'physics_outputs_commit_affine_delta_and_rollback_without_static_rewrites',
            'physics_output_batches_keep_schema_authority_and_original_error_index',
            'quaternion_output_reaches_3d_affine_cache_including_gimbal_lock',
            'physics_output_invalid_pose_and_disabled_target_preserve_components',
            'resident_solver_outputs_feed_component_transactions_for_120_ticks',
          ];
  for (const name of names)
    assert(
      result.stdout.includes(
        `${physicsTick ? 'native_execution::physics_tick::tests' : sourcePolicy ? 'native_program::engine_policy_tests' : `native_components::${suite}::tests`}::${name} ... ok`,
      ),
      name,
    );
  assert.deepEqual(hashes(), sources);
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        version: `${label}/1`,
        status: 'PASS',
        sources,
        command: ['cargo', ...args],
        passed: Number(summary[1]),
        ignored: Number(summary[2]),
        fullHostRegression: full,
        notCovered: [
          'public manifest selection of automatic physics scheduling',
          'public game manifest/compiler policy selection',
          'process adapter and embedded Player tests (separate commands)',
          'persisted solver codec',
          'Player physics journey',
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
    JSON.stringify({ status: 'FAIL', sources, error: String(error) }, null, 2),
  );
  throw error;
}
