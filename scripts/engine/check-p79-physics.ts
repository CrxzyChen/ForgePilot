import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { hashFile, runEngineGate } from './evidence.ts';
import { verifyEngineReceipt, type EngineReceipt } from './engine-receipt.ts';
import {
  requireRustCases,
  rustInputs,
  verifiedRustRegression,
} from '../r10/architecture-rust-regression.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

// Select the newest attempt, never hide a newer failure behind an older PASS.
const partials = new Map<
  string,
  { path: string; identity: string; cases: number }
>([
  ['content-v2', { identity: 'r14-physics-content/2', cases: 3, path: '' }],
  ['contact-work', { identity: 'r14-contact-work/1', cases: 3, path: '' }],
  [
    'character-variants',
    { identity: 'r14-physics-content/2', cases: 1, path: '' },
  ],
  [
    'physics-negatives',
    { identity: 'r14-physics-navigation/1', cases: 3, path: '' },
  ],
  [
    'physics-lifecycle',
    { identity: 'r14-physics-navigation/1', cases: 2, path: '' },
  ],
  [
    'physics-window',
    { identity: 'r14-physics-navigation/1', cases: 2, path: '' },
  ],
  ['content-v2-hot', { identity: 'r14-physics-content/2', cases: 2, path: '' }],
  [
    'player-motion-work',
    { identity: 'r14-player-motion-work/1', cases: 3, path: '' },
  ],
  [
    'player-process-work',
    { identity: 'r14-player-process-work/1', cases: 3, path: '' },
  ],
]);
for (const [task, item] of partials) {
  const root = join('artifacts/engine-functional/R14', task);
  const reports = readdirSync(root)
    .map((name) => join(root, name, 'result.json'))
    .filter(existsSync)
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  assert(reports.length, 'Missing actual partial receipt: ' + task);
  item.path = reports[0]!;
}
function current(task: string) {
  const item = partials.get(task)!;
  const receipt = JSON.parse(readFileSync(item.path, 'utf8')) as EngineReceipt;
  assert.equal(receipt.task, task);
  assert.equal(receipt.identity, item.identity);
  assert.equal(receipt.scope, 'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED');
  assert.equal(receipt.status, 'PASS');
  assert.equal(receipt.cases.length, item.cases);
  assert.equal(new Set(receipt.cases.map((c) => c.id)).size, item.cases);
  assert(receipt.cases.every((c) => c.status === 'PASS'));
  assert.deepEqual(receipt.failures, []);
  assert.deepEqual(receipt.skips, []);
  assert.deepEqual(receipt.changedInputs, []);
  for (const [path, hash] of Object.entries({
    ...receipt.hashes,
    ...receipt.artifactHashes,
  }))
    assert.equal(hashFile(path), hash, 'Stale evidence: ' + path);
  return { report: item.path, cases: receipt.cases };
}
const plan = JSON.parse(
  readFileSync('docs/design/ENGINE-FUNCTIONAL-PLAN.json', 'utf8'),
);
const round = plan.rounds.find((r: { code: string }) => r.code === 'R14');
const prerequisites = ['P78-01', 'P78-02'].map(
  (id) =>
    round.tasks.find((t: { id: string }) => t.id === id).evidence[0] as string,
);
await runEngineGate(
  'R14',
  'r14-physics-navigation/1',
  'P79-01',
  'IMPLEMENTATION',
  [
    {
      id: 'P79-01-C1',
      run() {
        for (const path of prerequisites)
          verifyEngineReceipt(path, 'r14-physics-navigation/1');
        return {
          content: current('content-v2'),
          contacts: current('contact-work'),
          characters: current('character-variants'),
          preservation: retainedRustAssertions(),
          scope:
            'Selected enter/stay/exit/restitution,32 characters in five actual variants; both declared delivery hosts retain256 physical bodies',
        };
      },
    },
    {
      id: 'P79-01-C2',
      run() {
        return {
          negatives: current('physics-negatives'),
          actualSolverIsolation: requireRustCases([
            'resident_active_contact_collection_rejects_overflow_without_truncation',
            'selected_contact_stay_shared_event_overflow_quarantines_without_truncation',
            'selected_contact_stay_restore_rejects_ghost_pairs_wrong_sensor_and_duplicates',
          ]),
          scope:
            'Actual admission/permission/shared-budget rejection and failed-session quarantine; component rollback is not solver/external-I/O rollback',
        };
      },
    },
    {
      id: 'P79-01-C3',
      run() {
        return {
          lifecycle: current('physics-lifecycle'),
          window: current('physics-window'),
          solverSave: current('content-v2'),
          scope:
            'Actual pause/resume, birth/death, complete solver restoration and continued execution; both full-scale Winit windows consume posted focus release once. Physical keyboard/foreground/photon qualification NOT_RUN',
        };
      },
    },
    {
      id: 'P79-01-C4',
      run() {
        const runtime = current('content-v2-hot'),
          player = current('player-process-work'),
          motion = current('player-motion-work');
        const details = player.cases[1]!.details as {
          profile: string;
          repetitions: number;
          measuredSteps: number;
          rows: Array<{ budgets: Record<string, boolean> }>;
        };
        assert.equal(details.profile, 'release');
        assert.equal(details.repetitions, 3);
        assert.equal(details.measuredSteps, 600);
        assert.equal(details.rows.length, 6);
        assert(
          details.rows.every((row) =>
            Object.values(row.budgets).every((v) => v === true),
          ),
        );
        return {
          runtime,
          player,
          motion,
          rustRegression: verifiedRustRegression().report,
          scope:
            'Original120+600 steps at256/256 bodies,32 characters,64 agents,16 obstacles; three Release repetitions in SDK and Player. Diagnostic sampler pauses outside per-step elapsed; no window FPS/physical input qualification',
        };
      },
    },
  ],
  [
    'scripts/engine/check-p79-physics.ts',
    'scripts/engine/engine-receipt.ts',
    'scripts/engine/evidence.ts',
    'scripts/engine/rust-preservation.ts',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    'docs/design/R14-CONTACT-WORK-CONTRACT.json',
    'docs/design/R14-PLAYER-MOTION-WORK-CONTRACT.json',
    'docs/design/R14-PLAYER-PROCESS-WORK-CONTRACT.json',
    ...prerequisites,
    ...[...partials.values()].map((item) => item.path),
    ...rustInputs(),
    ...nativeRuntimeEvidenceSources(),
  ],
  () => [],
);
