import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import contract from '../../docs/design/R12-SPACE-RESOURCE-CONTRACT.json' with { type: 'json' };
import { NativeProjectSession } from '../../studio/workspace/project-session-service.ts';
import { validNativeSpatialWork } from '../../studio/runtime-host/native-spatial-work.ts';
import type { NativeAdvance } from '../../studio/contracts/session-data.ts';
import {
  createSpaceResourceFixture,
  spaceObjectId,
} from './space-resource-fixture.ts';
import {
  compareHits,
  linearFixtureQueries,
  near,
  rebuildTranslations,
  type TranslationOracle,
} from './space-oracle.ts';
import { processObservation, referenceMachine } from './reference-machine.ts';
import { runEngineGate } from './evidence.ts';
import { nativeRuntimeEvidenceSources } from '../r10/native-runtime-sources.ts';

mkdirSync('artifacts/engine-functional/r12-spatial', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r12-spatial/run-'),
);
const fixture = createSpaceResourceFixture(scratch);
const parent = createSpaceResourceFixture(scratch, 'parent-only');
const parentManifest = join(parent.root, parent.spatialBaselineManifest);
const parentSource = JSON.parse(readFileSync(parentManifest, 'utf8'));
parentSource.systems[0].writable = [
  'instance:transform2d',
  'instance:transform3d',
].map((component) => ({ object: spaceObjectId(0), component }));
writeFileSync(parentManifest, JSON.stringify(parentSource));
writeFileSync(
  join(parent.root, 'scripts/space.ts'),
  `export const update={onFixedUpdate(ctx){ctx.writeField('fixture:object-0000','instance:transform2d','/position/x',10);ctx.writeField('fixture:object-0000','instance:transform3d','/position/x',10);}};\n`,
);
const binary = resolve('target/release/game-runtime.exe');
const artifacts: string[] = [];
const raw = (name: string, value: unknown) => {
  const path = join(scratch, `${name}.json`);
  writeFileSync(path, JSON.stringify(value, null, 2));
  artifacts.push(path);
  return path;
};
const open = (f: typeof fixture, observed = true) =>
  NativeProjectSession.open(f.root, binary, {
    manifestPath: f.spatialBaselineManifest,
    observe: false,
    render: false,
    observeTiming: observed,
    observeSdkAccess: observed,
    observeSdkSpatial: observed,
  });
async function matrices(
  session: Awaited<ReturnType<typeof open>>,
  expected: TranslationOracle,
) {
  const ids = [...expected.keys()];
  let checked = 0;
  for (let start = 0; start < ids.length; start += 256) {
    const reply = await session.observeObjectsNative(
      ids.slice(start, start + 256),
    );
    for (const item of reply.objects) {
      assert(item.exists && item.presentation);
      const position = expected.get(item.object)!;
      near(
        item.presentation.matrix,
        [1, 0, 0, 1, position.two[0], position.two[1]],
        item.object + ' 2d',
      );
      assert(item.presentation.matrix3d);
      near(
        item.presentation.matrix3d,
        [1, 0, 0, 0, 1, 0, 0, 0, 1, ...position.three],
        item.object + ' 3d',
      );
      checked++;
    }
  }
  assert.equal(checked, 1024);
  return checked;
}
type State = {
  tick: number;
  state: {
    systems: Record<
      string,
      { updates: number; region: unknown; nearest: unknown; ray: unknown }
    >;
  };
  [key: string]: unknown;
};
function rustCase(crate: string, name: string) {
  const args = [
    'test',
    '--locked',
    '-p',
    crate,
    '--lib',
    name,
    '--',
    '--exact',
    '--nocapture',
  ];
  const result = spawnSync('cargo', args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 60000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const path = join(scratch, `rust-${artifacts.length}.log`);
  writeFileSync(path, result.stdout + result.stderr);
  artifacts.push(path);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert((result.stdout + result.stderr).includes(`test ${name} ... ok`));
  assert(
    (result.stdout + result.stderr).includes('1 passed; 0 failed; 0 ignored'),
  );
  return { command: ['cargo', ...args], case: name, status: 'PASS', log: path };
}
const worldCase = (name: string) => rustCase('ai-game-world', name);
const runtimeCase = (name: string) => rustCase('ai-game-runtime', name);
async function measure(repetition: number) {
  const session = await open(fixture);
  const samples: NativeAdvance[] = [];
  let warm: ReturnType<typeof processObservation> | undefined;
  try {
    const frames = [...fixture.frames.slice(0, 120), ...fixture.frames];
    for (let tick = 0; tick < 720; tick += 8) {
      if (tick === 120) warm = processObservation(session.pid!);
      const reply = await session.advance(frames.slice(tick, tick + 8));
      assert.equal(reply.failure, null);
      samples.push(reply);
    }
    const final = processObservation(session.pid!);
    assert(warm);
    const timing = samples
      .flatMap((sample) => sample.timing?.records ?? [])
      .filter((r) => r.tick >= 120 && r.committed)
      .map((r) => r.elapsed_ms);
    assert.equal(timing.length, 600);
    const last = samples.at(-1)!;
    const work = last.spatial_work;
    assert(work && validNativeSpatialWork(work, true));
    assert.equal(work.overflowed, false);
    assert.equal(work.query_calls, 3 * 720);
    assert.equal(work.index2d_updates, 1024 + 64 * 720);
    assert.equal(work.index3d_updates, 1024 + 64 * 720);
    assert(
      work.max_query_visited_nodes <=
        contract.budgets.work.localQueryMaxVisitedNodes,
    );
    assert(
      work.max_query_tested_leaves <=
        contract.budgets.work.localQueryMaxTestedLeaves,
    );
    for (const sample of samples)
      for (const { world } of sample.ticks as Array<{
        world: {
          transform_computations: number;
          transform3d_computations: number;
        };
      }>) {
        assert.equal(world.transform_computations, 64);
        assert.equal(world.transform3d_computations, 64);
      }
    assert.equal(last.world_work?.full_world_snapshots, 0);
    assert.equal(last.work.module_compilations, 1);
    const checkpoint = await session.checkpoint();
    const stateHash = createHash('sha256')
      .update(JSON.stringify(checkpoint))
      .digest('hex');
    const ordered = [...timing].sort((a, b) => a - b);
    const p95 = ordered[Math.ceil(timing.length * 0.95) - 1]!,
      p99 = ordered[Math.ceil(timing.length * 0.99) - 1]!;
    const record = {
      repetition,
      timing,
      p95,
      p99,
      cpuMsPerTick: (final.cpuMs - warm.cpuMs) / 600,
      peakRssBytes: final.peakRssBytes,
      warmRssGrowthBytes: final.rssBytes - warm.rssBytes,
      spatialWork: work,
      worldWork: last.world_work,
      work: last.work,
      stateHash,
      raw: join(scratch, `measurement-${repetition}.json.gz`),
      scope: 'Spatial CPU/work only; resource window qualification NOT_RUN',
    };
    writeFileSync(
      record.raw,
      gzipSync(JSON.stringify({ record, samples, checkpoint, warm, final })),
    );
    artifacts.push(record.raw);
    assert(p95 <= contract.budgets.tickElapsedP95Ms, `P95 ${p95}`);
    assert(p99 <= contract.budgets.tickElapsedP99Ms, `P99 ${p99}`);
    assert(record.cpuMsPerTick <= contract.budgets.meanProcessCpuMsPerTick);
    assert(
      final.peakRssBytes <= contract.budgets.runtimePeakRssMiB * 1024 * 1024,
    );
    assert(
      record.warmRssGrowthBytes <=
        contract.budgets.warmRssGrowthMiB * 1024 * 1024,
    );
    return record;
  } finally {
    await session.close();
    assert.equal(session.transportResidency.childProcesses, 0);
    assert.equal(session.transportResidency.queuedRequests, 0);
  }
}
await runEngineGate(
  'R12',
  contract.identity,
  'P73-01',
  'IMPLEMENTATION',
  [
    {
      id: 'P73-01-C1',
      async run() {
        const session = await open(fixture);
        const records: unknown[] = [];
        let held = 0;
        try {
          await matrices(session, rebuildTranslations(fixture));
          for (let tick = 0; tick < 12; tick++) {
            const expected = linearFixtureQueries(
              rebuildTranslations(fixture, tick - 1, held),
              tick,
            );
            const reply = await session.advance([fixture.frames[tick]!]);
            assert.equal(reply.failure, null);
            for (const input of fixture.frames[tick]!)
              held = Number(input.value);
            const checkpoint = (await session.checkpoint()) as State;
            const state = checkpoint.state.systems['fixture:space-system']!;
            for (const kind of ['region', 'nearest', 'ray'] as const)
              compareHits(state[kind], expected[kind]);
            const checked = await matrices(
              session,
              rebuildTranslations(fixture, tick, held),
            );
            records.push({
              tick,
              checkedMatricesPerDimension: checked,
              expectedQueries: expected,
              world: reply.ticks,
            });
          }
        } finally {
          await session.close();
        }
        const affine = worldCase(
          'native_components::transform2d::tests::native_transform2d_incremental_matches_independent_matrix_reference',
        );
        const three = worldCase(
          'native_components::spatial3d::tests::native_spatial3d_affine_corners_incremental_and_rebuild',
        );
        const mutation = worldCase(
          'native_spatial::tests::seeded_mutations_match_linear_oracle',
        );
        return {
          raw: raw('full-oracle', {
            records,
            affine,
            three,
            mutation,
            scope:
              '12 whole-world translation rebuilds and linear query oracles on 1024 objects; original affine/shear and seeded tree mutation oracles executed separately',
          }),
          objects: 1024,
        };
      },
    },
    {
      id: 'P73-01-C2',
      run() {
        const tests = [
          worldCase(
            'native_object_graph::tests::native_object_graph_rejects_cycles_bad_metadata_and_partial_updates',
          ),
          worldCase(
            'native_components::transform2d::tests::native_transform2d_deep_chain_and_nonfinite_reject_atomically',
          ),
          worldCase(
            'native_components::spatial3d::tests::native_spatial3d_failed_changes_leave_index_and_transform_unchanged',
          ),
          runtimeCase(
            'retained_world_tests::native_components_spatial2d_tests::spatial_sdk_strict_values_isolation_and_scope',
          ),
          runtimeCase(
            'retained_world_tests::native_components_spatial_mixed_tests::mixed_extension_does_not_change_single_space_request_shapes',
          ),
          runtimeCase(
            'retained_world_tests::native_components_spatial2d_tests::spatial_work_tracks_host_and_guest_walks_without_checkpoint_or_rollback_authority',
          ),
        ];
        return {
          raw: raw('negative-and-rollback', tests),
          scope:
            'Original cycles/nonfinite/dimension/limit=257 rejection and scope/rollback assertions; broad-phase candidates only',
        };
      },
    },
    {
      id: 'P73-01-C3',
      run() {
        const tests = [
          worldCase(
            'native_components::transform2d::tests::native_transform2d_affine_incremental_reparent_and_delete',
          ),
          worldCase(
            'native_components::transform2d::tests::component_enabled_transform_recomputes_only_affected_subtree',
          ),
          worldCase(
            'native_components::transform3d::tests::native_transform3d_incremental_reference_static_reparent_disable_delete',
          ),
          worldCase(
            'native_components::spatial2d::tests::committed_spatial_filters_shape_changes_delete_and_close',
          ),
          worldCase(
            'native_components::spatial3d::tests::native_spatial3d_layers_bounds_enable_flags_and_deletion',
          ),
          runtimeCase(
            'retained_world_tests::native_components_spatial2d_tests::spatial_execution_checkpoint_rebuilds_and_continues',
          ),
          runtimeCase(
            'retained_world_tests::native_components_spatial_mixed_tests::mixed_binding_preserves_value_isolation_and_callback_expiry',
          ),
          runtimeCase(
            'native_session::tests::native_session_spatial_work_is_optional_retry_stable_and_not_authority',
          ),
        ];
        return {
          raw: raw('lifecycle', tests),
          scope:
            'Structural deletion/recreation/reparent, enabled/visible filtering, explicit checkpoint reconstruction and detached result/callback expiry; no solver rollback claim',
        };
      },
    },
    {
      id: 'P73-01-C4',
      async run() {
        assert.equal(
          referenceMachine().id,
          contract.budgets.referenceMachineId,
        );
        const session = await open(parent);
        const parentRecords: NativeAdvance[] = [];
        try {
          for (let tick = 0; tick < 12; tick++) {
            const reply = await session.advance([[]]);
            assert.equal(reply.failure, null);
            const world = (
              reply.ticks[0] as {
                world: {
                  transform_computations: number;
                  transform3d_computations: number;
                };
              }
            ).world;
            assert.equal(world.transform_computations, tick === 0 ? 17 : 0);
            assert.equal(world.transform3d_computations, tick === 0 ? 17 : 0);
            await matrices(session, rebuildTranslations(parent, -1, 0, 10));
            parentRecords.push(reply);
          }
          const last = parentRecords.at(-1)!;
          assert.equal(last.spatial_work?.index2d_updates, 1024 + 17);
          assert.equal(last.spatial_work?.index3d_updates, 1024 + 17);
        } finally {
          await session.close();
        }
        const parentPath = raw('parent-and-unchanged-static', parentRecords);
        const measurements: Awaited<ReturnType<typeof measure>>[] = [];
        for (let repetition = 1; repetition <= 3; repetition++)
          measurements.push(await measure(repetition));
        assert(
          measurements.every((m) => m.stateHash === measurements[0]!.stateHash),
        );
        const work = measurements[0]!.spatialWork;
        assert(validNativeSpatialWork(work, true));
        assert(
          !validNativeSpatialWork({ ...work, query_visited_nodes: -1 }, true),
        );
        assert(!validNativeSpatialWork({ ...work, unknown: 1 }, true));
        assert(
          !validNativeSpatialWork(
            { ...work, version: 'native-spatial-work/99' },
            true,
          ),
        );
        assert(validNativeSpatialWork(undefined, false));
        assert(!validNativeSpatialWork(work, false));
        worldCase(
          'native_components::spatial_work::spatial_work_saturates_explicitly_and_keeps_maxima_and_dimensions_separate',
        );
        return {
          raw: raw('performance-and-attribution', {
            measurements,
            parentPath,
            scope:
              'Frozen spatial CPU and work targets only; resource/window/device qualification remains NOT_RUN',
          }),
          moving: 64,
          static: 960,
          parentAffected: 17,
        };
      },
    },
  ],
  [
    'docs/design/R12-SPACE-RESOURCE-CONTRACT.json',
    'scripts/engine/check-p73-spatial.ts',
    'scripts/engine/space-resource-fixture.ts',
    'scripts/engine/space-oracle.ts',
    'scripts/engine/reference-machine.ts',
    'scripts/engine/evidence.ts',
    binary,
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
    ...parent.files,
  ],
  () => artifacts,
);
