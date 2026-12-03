import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const base = resolve('artifacts/r10-physics-execution-checkpoint-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const files = ['Cargo.toml', 'Cargo.lock', 'scripts/check-r10-physics-execution-checkpoint.ts',
  'docs/testing/R10-PHYSICS-HOST-CHECKPOINT-v1.json',
  'docs/testing/R10-PHYSICS-EXECUTION-CHECKPOINT-v1.json',
  'docs/testing/R10-PHYSICS-PROGRAM-RESTORE-v1.json',
  'docs/testing/R10-PHYSICS-EXTERNAL-RESTORE-v2.json',
  'docs/testing/R10-PHYSICS-RESTORE-AUTHORITY-v1.json',
  'docs/testing/R10-PHYSICS-DEFINITION-IDENTITY-v1.json',
  'docs/testing/R10-PHYSICS-PREFAB-IDENTITY-v1.json',
  'docs/testing/R10-PHYSICS-HOST-EXTERNAL-v1.json',
  'docs/testing/R10-PHYSICS-MAILBOX-v1.json',
  'docs/testing/R10-NAVIGATION-PHYSICS-SAVE-v1.json',
  ...readdirSync('crates', { recursive: true }).map(p => join('crates', String(p)))
    .filter(p => statSync(p).isFile()),
  ...['third-party/rapier2d', 'third-party/rapier3d'].flatMap(root =>
    readdirSync(root, { recursive: true }).map(p => join(root, String(p))).filter(p => statSync(p).isFile())),
];
const hash = (p: string) => createHash('sha256').update(readFileSync(p)).digest('hex');
const fingerprint = () => Object.fromEntries(files.map(p => [p, hash(p)]));
const hashes = fingerprint();
const args = ['test', '--locked', '-p', 'ai-game-runtime', '--lib'];
const child = spawnSync('cargo', args, { encoding: 'utf8', windowsHide: true, timeout: 240000, maxBuffer: 16 * 1024 * 1024 });
const log = join(output, 'tests.log');
writeFileSync(log, `${child.stdout ?? ''}\n${child.stderr ?? ''}`);
let failure: string | null = null;
try {
  assert.equal(child.status, 0, String(child.error ?? child.stderr));
  assert.match(child.stdout, /251 passed; 0 failed; 6 ignored; 0 measured; 0 filtered out/);
  for (const name of ['navigation_save_restores_solver_obstacles_cancel_and_removed_agent',
    'navigation_save_rejects_forged_observations_and_source',
    'navigation_save_rejects_pending_commands_and_obstacle_updates',
    'physics_mailbox_external_restore_projects_and_cancels_once',
    'physics_mailbox_projection_rejects_invalid_batches_without_mutation',
    'physics_program_external_restore_continues_and_rejects_forgery',
    'physics_external_envelope_bounds_and_integrity',
    'physics_external_json_preserves_binary_floats',
    'physics_restore_authority_validates_prefab_object_mapping',
    'physics_restore_authority_rejects_changed_world_and_body_definitions',
    'physics_restore_authority_rejects_forged_birth_privileges',
    'physics_program_restore_allows_authorized_initial_body_recreation',
    'physics_program_restore_preserves_prefab_lifecycle_and_namespace_authority',
    'physics_program_restore_does_not_resurrect_deleted_initial_bindings',
    'physics_execution_checkpoint_restores_script_components_and_full_solver',
    'physics_execution_checkpoint_preserves_engine_authority_and_failed_session_rules',
    'physics_state_restore_limits_engine_event_and_system_authority',
    'physics_driver_checkpoint_restores_birth_indexes_and_continuation',
    'physics_driver_checkpoint_rejects_every_pending_queue',
    'physics_driver_checkpoint_preserves_character_state_and_rejects_bad_metadata']) {
    assert.ok(child.stdout.includes(`${name} ... ok`));
  }
  assert.deepEqual(fingerprint(), hashes, 'sources changed during evidence run');
} catch (error) { failure = String(error); }
writeFileSync(join(output, 'result.json'), JSON.stringify({ status: failure ? 'FAIL' : 'PASS',
  qualification: 'NOT_RUN', command: ['cargo', ...args], exitCode: child.status, hashes,
  logHash: hash(log), failure,
  scope: 'Opaque complete in-memory physics execution restore and full host unit regressions; six existing ignored tests are not acceptance evidence. External execution envelope and in-process source-admitted restoration are wired; no disk save, process protocol or new-process qualification.' }, null, 2));
console.log(`${failure ? 'FAIL' : 'PASS'} physics host checkpoint ${output}`);
if (failure) throw Error(failure);
