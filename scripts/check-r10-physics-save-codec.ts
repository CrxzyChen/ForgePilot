import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';

const base = resolve('artifacts/r10-physics-external-restore-v2');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = [
  'Cargo.toml',
  'Cargo.lock',
  'crates/physics/Cargo.toml',
  'docs/testing/R10-PHYSICS-SAVE-CODEC-v1.json',
  'docs/testing/R10-PHYSICS-EXTERNAL-RESTORE-v2.json',
  'docs/testing/R10-PHYSICS-DEFINITION-IDENTITY-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-STORAGE-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-NUMERIC-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-MASS-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-MEMBERSHIP-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-CONTACT-GRAPH-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-SOLVER-BUCKETS-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-CONTACT-CACHE-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-BROAD-PHASE-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-BODY-POLICY-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-SOLVER-HINTS-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-INVALIDATED-HINTS-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-STATE-SCHEMA-v1.json',
  'docs/testing/R10-PHYSICS-SAVE-ISLAND-POLICY-v1.json',
  'docs/testing/R10-PHYSICS-BROAD-PAIR-RELEASE-v1.json',
  'docs/testing/R10-PHYSICS-COLOR-RELEASE-v1.json',
  'docs/testing/R10-PHYSICS-ISLAND-REMOVAL-COUNT-v1.json',
  'docs/testing/R10-PHYSICS-ISLAND-CLOCK-v1.json',
  'scripts/check-r10-physics-save-codec.ts',
  ...readdirSync('crates/physics/src', { recursive: true })
    .filter((p) => String(p).endsWith('.rs'))
    .map((p) => join('crates/physics/src', String(p))),
  ...['third-party/rapier2d', 'third-party/rapier3d'].flatMap((root) =>
    readdirSync(root, { recursive: true })
      .map((p) => join(root, String(p)))
      .filter((p) => statSync(p).isFile()),
  ),
];
const hash = (p: string) =>
  createHash('sha256').update(readFileSync(p)).digest('hex');
const fingerprint = () => Object.fromEntries(files.map((p) => [p, hash(p)]));
const hashes = fingerprint();
const args = ['test', '--locked', '-p', 'ai-game-physics', '--lib'];
const child = spawnSync('cargo', args, {
  encoding: 'utf8',
  windowsHide: true,
  timeout: 240000,
  maxBuffer: 16 * 1024 * 1024,
});
const log = join(output, 'tests.log');
writeFileSync(log, `${child.stdout ?? ''}\n${child.stderr ?? ''}`);
let failure: string | null = null;
try {
  assert.equal(child.status, 0, String(child.error ?? child.stderr));
  assert.match(
    child.stdout,
    /84 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out/,
  );
  for (const name of [
    'definition_identity_tests::definition_identity_excludes_live_state_and_semantic_ids',
    'definition_identity_tests::definition_identity_detects_authored_shape_material_and_configuration_changes',
    'external_restore_tests::external_restore_preserves_full_world_across_contact_and_slot_reuse',
    'external_restore_tests::external_restore_rejects_legacy_dimension_corruption_and_noncanonical_state',
    'checkpoint_state_schema_tests::island_policy_rejects_unbounded_cooldown_and_topology_rebootstrap',
    'checkpoint_state_schema_tests::island_policy_accepts_expired_and_bounded_cooldowns',
    'checkpoint_solver_bucket_tests::invalidated_solver_hints_reject_nonzero_count_without_dynamic_bit',
    'checkpoint_solver_bucket_tests::invalidated_solver_hints_preserve_internal_continuation',
    'island_counter_tests::pending_island_removal_count_survives_u32_boundary',
    'island_counter_tests::island_sleep_clock_boundary_preserves_split_cooldown',
    'island_counter_tests::island_sleep_clock_rebase_preserves_existing_deadlines',
    'checkpoint_state_schema_tests::state_schema_rejects_force_dimensions_and_unexposed_collider_policy',
    'checkpoint_state_schema_tests::state_schema_rejects_missing_duplicate_and_injected_nested_fields',
    'checkpoint_state_schema_tests::state_schema_accepts_public_collision_groups_and_sensor_contract',
    'checkpoint_solver_bucket_tests::solver_hints_reject_joint_erasure_of_hint_and_bucket_membership',
    'checkpoint_solver_bucket_tests::solver_colors_reject_coherent_ownership_transfer_to_unrelated_body',
    'checkpoint_body_policy_tests::body_policy_rejects_resealed_ccd_sleep_and_unexposed_settings',
    'checkpoint_body_policy_tests::body_policy_rejects_coherently_erased_live_bvh',
    'checkpoint_body_policy_tests::body_policy_fast_ccd_checkpoint_preserves_internal_continuation',
    'checkpoint_broad_phase_tests::broad_tree_rejects_resealed_topology_and_leaf_map_corruption',
    'checkpoint_broad_phase_tests::broad_pairs_reject_resealed_map_adjacency_and_pending_handles',
    'checkpoint_broad_phase_tests::broad_tree_accepts_empty_single_multi_leaf_and_reinsert_states',
    'checkpoint_broad_phase_tests::broad_pairs_release_on_reused_slots',
    'checkpoint_contact_cache_tests::contact_cache_rejects_resealed_geometry_ids_and_workspace',
    'checkpoint_contact_cache_tests::contact_cache_rejects_resealed_recycle_rotations_and_limits',
    'checkpoint_contact_cache_tests::contact_cache_accepts_evolving_primitive_shape_matrix_without_mutation',
    'checkpoint_solver_bucket_tests::solver_buckets_reject_resealed_references_masks_and_missing_constraints',
    'checkpoint_solver_bucket_tests::solver_buckets_accept_high_bit_static_contact_masks',
    'solver_color_release_tests::solver_colors_are_released_over_repeated_collider_removal',
    'checkpoint_contact_graph_tests::graph_rejects_resealed_cycles_dangling_edges_and_collider_indices',
    'checkpoint_contact_graph_tests::graph_rejects_resealed_island_contact_link_inconsistency',
    'checkpoint_contact_graph_tests::graph_accepts_contact_sensor_deletion_and_reuse_in_both_dimensions',
    'checkpoint_storage::tests::membership_rejects_resealed_queue_corruption',
    'checkpoint_storage::tests::membership_rejects_resealed_island_indices_and_free_slots',
    'checkpoint_storage::tests::membership_accepts_sleep_wake_removal_and_slot_reuse',
    'checkpoint_storage::tests::derived_mass_rejects_resealed_two_dimensional_tensors_and_sources',
    'checkpoint_storage::tests::derived_mass_rejects_resealed_three_dimensional_inertia_and_mass',
    'checkpoint_storage::tests::derived_mass_accepts_live_configuration_and_pose_updates',
    'checkpoint_storage::tests::physical_state_rejects_resealed_solver_and_numeric_corruption',
    'checkpoint_storage::tests::physical_state_accepts_configured_shapes_and_evolved_positions',
    'checkpoint_storage::tests::physical_state_rejects_resealed_three_dimensional_geometry',
    'checkpoint_storage::tests::storage_rejects_resealed_arena_corruption',
    'checkpoint_storage::tests::storage_rejects_resealed_identity_and_parent_corruption',
    'checkpoint_storage::tests::storage_accepts_two_and_three_dimensional_slot_reuse',
    'checkpoint_wire::tests::external_container_bounds_and_corruption_reject',
    'checkpoint_wire::tests::external_container_checks_well_checksummed_cbor_before_deserialization',
    'checkpoint_wire::tests::external_container_aggregate_nodes_are_bounded',
    'tests::two_dimensional_checkpoint_preserves_solver_continuation',
    'tests::three_dimensional_checkpoint_preserves_solver_continuation',
  ])
    assert(child.stdout.includes(`test ${name} ... ok`), name);
  assert.deepEqual(fingerprint(), hashes);
  for (const name of ['rapier2d', 'rapier3d']) {
    const root = join('third-party', name);
    const upstream = JSON.parse(readFileSync(join(root, 'UPSTREAM.json'), 'utf8'));
    const changed = Object.entries(upstream.sourceFiles)
      .filter(([p, expected]) => hash(join(root, p)) !== expected)
      .map(([p]) => p);
    assert.deepEqual(changed.sort(), [
      'src/dynamics/island_manager/global_split.rs',
      'src/dynamics/island_manager/local_split.rs',
      'src/dynamics/island_manager/persistent.rs',
      'src/geometry/broad_phase_bvh/update.rs',
      'src/geometry/narrow_phase/pair_management.rs',
    ]);
  }
} catch (error) {
  failure = String(error);
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failure ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      hashes,
      command: ['cargo', ...args],
      pid: child.pid,
      exitCode: child.status,
      logHash: hash(log),
      failure,
      scope:
        'V2 external physics candidate: bounded container, full implemented semantic preflight, canonical typed roundtrip and exact next-tick continuation across contact/removal/reuse fixtures. No historical authenticity, host source permissions, disk/new-process persistence or performance qualification.',
    },
    null,
    2,
  ),
);
console.log(`${failure ? 'FAIL' : 'PASS'} physics save codec ${output}`);
if (failure) throw Error(failure);
