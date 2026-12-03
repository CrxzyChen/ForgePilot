import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import {
  physicsWorkKeys,
  navigationWorkKeys,
  validNativeBackendWork,
} from '../../studio/runtime-host/native-backend-work.ts';
import { createMotionFixture } from './motion-fixture.ts';
import {
  measureMotionRuntime,
  motionBudgetObservations,
} from './motion-measurement.ts';
import { hashFile } from './evidence.ts';

mkdirSync('artifacts/engine-functional/r14-backend-work', { recursive: true });
const output = mkdtempSync(
  resolve('artifacts/engine-functional/r14-backend-work/run-'),
);
const fixture = createMotionFixture(output),
  runtime = resolve('target/release/game-runtime.exe');
const files: string[] = [];
const cases = [];
const physics = Object.fromEntries(physicsWorkKeys.map((key) => [key, 0])),
  navigation = Object.fromEntries(navigationWorkKeys.map((key) => [key, 0]));
const valid = { version: 'native-backend-work/1', physics, navigation };
assert(validNativeBackendWork(valid, true, true, true));
assert(validNativeBackendWork(undefined, false, true, true));
const invalid = [
  { ...valid, version: 'unknown' },
  { ...valid, extra: 0 },
  { ...valid, physics: null },
  { ...valid, navigation: null },
  { ...valid, physics: { ...physics, steps: -1 } },
  { ...valid, physics: { ...physics, steps: 1.1 } },
  {
    ...valid,
    navigation: { ...navigation, iterations: Number.MAX_SAFE_INTEGER + 1 },
  },
  { ...valid, navigation: { ...navigation, completed: NaN } },
  { ...valid, navigation: { ...navigation, pointer: 7 } },
];
for (const value of invalid)
  assert(!validNativeBackendWork(value, true, true, true));
assert(!validNativeBackendWork(valid, false, true, true));
assert(!validNativeBackendWork(valid, true, false, false));
cases.push({
  id: 'backend-work-validation',
  status: 'PASS',
  invalidCases: invalid.length + 2,
  defaultNoPayload: true,
});
const rows = [];
for (let sceneIndex = 0; sceneIndex < 2; sceneIndex++) {
  const equivalents: Awaited<ReturnType<typeof measureMotionRuntime>>[] = [];
  for (const [batch, observed] of [
    [1, true],
    [8, true],
    [8, false],
  ] as const) {
    console.log(
      `R14 backend work scene=${sceneIndex} batch=${batch} counters=${observed}`,
    );
    const row = await measureMotionRuntime(
      fixture,
      runtime,
      output,
      sceneIndex,
      batch,
      observed,
      0,
    );
    files.push(row.raw);
    rows.push(row);
    equivalents.push(row);
    assert.equal(row.status, 'PASS', JSON.stringify(row.failure));
    const raw = JSON.parse(gunzipSync(readFileSync(row.raw)).toString());
    if (observed) {
      assert.equal(row.measuredSolverCaptures, 0);
      assert.equal(row.physicsWork!.steps, 720);
      assert.equal(row.physicsWork!.configured_insertions, 256);
      // character_motion increments this same query counter once per applied
      // controller command; include those real sweeps instead of labeling all
      // queries as guest rays. The fixture submits no other physics commands.
      assert.equal(
        row.physicsWork!.query_requests,
        720 + row.physicsWork!.commands_applied,
      );
      assert.equal(row.worldWork!.full_world_snapshots, 0);
      assert.equal(row.work!.module_compilations, 1);
      let units = 0,
        sourceRasters = 0,
        cooks = 0,
        updates = 0;
      for (const sample of raw.samples) {
        assert(
          validNativeBackendWork(
            sample.backend_work,
            true,
            true,
            sceneIndex === 1,
          ),
        );
        if (sceneIndex === 1) {
          const n = sample.backend_work.navigation;
          assert(
            n.scheduling_units - units <=
              64 * (sample.next_tick - sample.start_tick),
          );
          assert.equal(n.source_rasterizations, 1);
          assert(n.source_rasterizations >= sourceRasters);
          units = n.scheduling_units;
          sourceRasters = n.source_rasterizations;
          if (sample.next_tick === 30) {
            cooks = n.cooks;
            updates = n.obstacle_updates;
          }
          if (sample.next_tick === 31) {
            assert.equal(n.cooks, cooks);
            assert.equal(n.obstacle_updates, updates);
          }
        }
      }
      if (sceneIndex === 1) {
        assert.equal(row.navigationWork!.source_rasterizations, 1);
        assert.equal(row.navigationWork!.cooks, 4);
        assert.equal(row.navigationWork!.obstacle_updates, 3);
      }
    } else {
      assert.equal(row.backendWork, undefined);
      assert(
        raw.samples.every(
          (s: { backend_work?: unknown }) => s.backend_work === undefined,
        ),
      );
    }
  }
  assert(equivalents.every((r) => r.stateHash === equivalents[0]!.stateHash));
  cases.push({
    id: 'ordinary-backend-work-' + sceneIndex,
    status: 'PASS',
    completeStateEquivalent: true,
    measurements: equivalents,
    budgets: equivalents.map((m) => motionBudgetObservations(m)),
    scope:
      'Host scalar work and unchanged authoritative state only; not all P79-01/P79-02 criteria',
  });
}
const inputFiles = [
  'scripts/engine/check-r14-backend-work.ts',
  'scripts/engine/motion-fixture.ts',
  'scripts/engine/motion-measurement.ts',
  'studio/contracts/session-data.ts',
  'studio/runtime-host/native-backend-work.ts',
  'studio/runtime-host/native-project-session.ts',
  'crates/engine-runtime/src/native_session.rs',
  'crates/engine-runtime/src/native_session/backend_work_tests.rs',
  runtime,
  ...fixture.files,
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      identity: 'r14-backend-work/1',
      status: 'PASS',
      scope: 'PARTIAL_IMPLEMENTATION_NOT_ACCEPTED',
      cases,
      failures: [],
      skips: [],
      qualification: 'NOT_RUN',
      hashes: Object.fromEntries(inputFiles.map((f) => [f, hashFile(f)])),
      artifactHashes: Object.fromEntries(files.map((f) => [f, hashFile(f)])),
      requiredRemaining: [
        'restitution content admission',
        'start/stay/end semantics',
        'full physics/navigation negative and lifecycle matrix',
        'actual Player diagnostics',
        'P79/P80 frozen qualification',
      ],
    },
    null,
    2,
  ) + '\n',
);
console.log(`PASS R14 backend work only; no task acceptance: ${output}`);
