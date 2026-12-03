import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import contract from '../../docs/design/R14-PHYSICS-CONTENT-V2.json' with { type: 'json' };
import parentContract from '../../docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json' with { type: 'json' };
import { referenceMachine } from './reference-machine.ts';
import { createMotionFixture } from './motion-fixture.ts';
import {
  measureMotionRuntime,
  motionBudgetObservations,
} from './motion-measurement.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';
import {
  contactWorkKeys,
  validNativeContactWork,
} from '../../studio/runtime-host/native-contact-work.ts';
import { gunzipSync } from 'node:zlib';

mkdirSync('artifacts/engine-functional/r14-content-hot', { recursive: true });
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-content-hot/run-'),
);
const fixture = createMotionFixture(output);
for (const path of fixture.manifests) {
  const target = join(fixture.root, path);
  const manifest = JSON.parse(readFileSync(target, 'utf8'));
  manifest.physics.version = contract.selection;
  manifest.physics.layers.forEach((layer: { restitution: number }) => {
    layer.restitution = 0;
  });
  writeFileSync(target, JSON.stringify(manifest, null, 2) + '\n');
}
const runtime = resolve('target/release/game-runtime.exe');
const files: string[] = [...fixture.files];
assert.equal(referenceMachine().id, parentContract.budgets.referenceMachineId);
await runEngineGate(
  'R14',
  contract.identity,
  'content-v2-hot',
  'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
  [0, 1].map((sceneIndex) => ({
    id: sceneIndex
      ? '3d-selected-continued-contacts-720-ticks'
      : '2d-selected-continued-contacts-720-ticks',
    async run() {
      // Exact original layout, body/controller/agent scale and authored script;
      // only the explicitly versioned contact selection changes. No fixture
      // relocation, suppressed events or inflated delivery budgets to obtain PASS.
      const rows = [];
      const modes = [
        [8, true, 0],
        [1, true, 0],
        [4, true, 0],
        [8, false, 0],
        [8, true, 1],
        [8, true, 2],
        [8, true, 3],
      ] as const;
      for (const [batch, observed, repetition] of modes) {
        console.log(
          `R14 content/2 scene=${sceneIndex} batch=${batch} diagnostics=${observed} repetition=${repetition}`,
        );
        const row = await measureMotionRuntime(
          fixture,
          runtime,
          output,
          sceneIndex,
          batch,
          observed,
          repetition,
        );
        rows.push(row);
        files.push(row.raw);
        const live = join(output, 'live-' + sceneIndex + '.json');
        writeFileSync(live, JSON.stringify(rows, null, 2) + '\n');
        if (!files.includes(live)) files.push(live);
        assert.equal(row.status, 'PASS', JSON.stringify(row.failure));
        assert.equal(row.committedTicks, 720);
        assert.equal(
          row.stateHash,
          rows[0]!.stateHash,
          'Complete encoded save must agree across batch, counters and repetitions',
        );
        assert(row.coldReadyMs! <= parentContract.budgets.coldReadyMaxMs);
        assert(row.closeMs! <= parentContract.budgets.closeMaxMs);
        if (observed) {
          assert.equal(row.physicsWork!.steps, 720);
          assert.equal(row.physicsWork!.configured_insertions, 256);
          assert.equal(row.measuredSolverCaptures, 0);
          assert.equal(row.worldWork!.full_world_snapshots, 0);
          const work = row.contactWork!;
          assert(validNativeContactWork(work, true, true));
          assert.equal(work.active_contact_scans, 720);
          assert(
            work.contact_pair_candidates + work.intersection_pair_candidates >=
              work.active_contacts_returned,
          );
          assert.equal(
            work.changed_events_emitted,
            work.changed_events_returned,
          );
          assert(
            work.continued_events_emitted <= work.active_contacts_returned,
          );
          const samples = JSON.parse(
            gunzipSync(readFileSync(row.raw)).toString(),
          ).samples;
          let previous = Object.fromEntries(
            contactWorkKeys.map((key) => [key, 0]),
          );
          for (const sample of samples) {
            assert(validNativeContactWork(sample.contact_work, true, true));
            for (const key of contactWorkKeys)
              assert(sample.contact_work[key] >= previous[key]);
            assert.equal(
              sample.contact_work.active_contact_scans,
              sample.next_tick,
            );
            previous = sample.contact_work;
          }
          for (const [budget, passed] of Object.entries(
            motionBudgetObservations(row),
          ))
            assert.equal(passed, true, budget);
        } else {
          assert.equal(row.backendWork, undefined);
          assert.equal(row.contactWork, undefined);
          assert.equal(row.timing.length, 0);
        }
      }
      const path = join(output, 'observed-' + sceneIndex + '.json');
      writeFileSync(
        path,
        JSON.stringify(
          {
            rows,
            budgets: rows
              .filter((row) => row.observed)
              .map((row) => motionBudgetObservations(row)),
            qualification: 'NOT_RUN',
            observedRepetitions: [1, 2, 3],
            scope:
              'Exact-scale Release SDK CPU path, three repetitions, batch/counter complete-state parity; no Player timing, window/input, all character variants or P79 acceptance.',
          },
          null,
          2,
        ) + '\n',
      );
      files.push(path);
      return { report: path, scope: 'PARTIAL_PROBE_NO_QUALIFICATION' };
    },
  })),
  [
    'scripts/engine/check-r14-content-hot.ts',
    'docs/design/R14-PHYSICS-CONTENT-V2.json',
    'docs/design/R14-PHYSICS-NAVIGATION-CONTRACT.json',
    'docs/design/R14-CONTACT-WORK-CONTRACT.json',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/motion-fixture.ts',
    'scripts/engine/motion-measurement.ts',
    runtime,
    ...nativeRuntimeEvidenceSources(),
  ],
  () => files,
);
