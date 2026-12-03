import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { validNativeWorldWork } from '../studio/runtime-host/native-world-work.ts';
import type { NativeAdvance } from '../studio/contracts/session-data.ts';
import { createRuntimeFixture } from './engine/runtime-fixture.ts';
import { hashFile, runEngineGate } from './engine/evidence.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

mkdirSync('artifacts/engine-functional/r11-world', { recursive: true });
const scratch = mkdtempSync(
  resolve('artifacts/engine-functional/r11-world/run-'),
);
const binary = resolve('target/release/game-runtime.exe');
const fixture = createRuntimeFixture(scratch);
const artifacts: string[] = [];
const probes = ['batch', 'scalar'].map((mode) => {
  const fixture = createRuntimeFixture(scratch, `query-${mode}`);
  for (let i = 1; i < 16; i++)
    writeFileSync(
      join(fixture.root, `scripts/group-${i}.ts`),
      'export const update = {onFixedUpdate(){}};\n',
    );
  const manifest = JSON.parse(
    readFileSync(join(fixture.root, 'scripts/runtime.json'), 'utf8'),
  );
  const objects = JSON.parse(
    readFileSync(join(fixture.root, 'scenes/main.game.json'), 'utf8'),
  ).objects;
  manifest.systems[0].writable = objects
    .slice(0, 256)
    .map((o: { id: string }) => ({
      object: o.id,
      component: 'instance:state',
    }));
  writeFileSync(
    join(fixture.root, 'scripts/runtime.json'),
    JSON.stringify(manifest) + '\n',
  );
  writeFileSync(
    join(fixture.root, 'scripts/group-0.ts'),
    `export const update={onFixedUpdate(ctx){
    const members=[]; let after=null;
    do {const page=ctx.queryComponents('fixture:aux',after,256);members.push(...page.keys);after=page.next;} while(after);
    if(members.length!==1024 || new Set(members.map(k=>k.object+'/'+k.component)).size!==1024)throw Error('pagination duplicate/omission');
    for(let i=0;i<512;i++)for(let c=0;c<2;c++)if(members[2*i+c].object!=='fixture:object-'+String(i).padStart(3,'0') || members[2*i+c].component!==(c===0?'instance:aux-a':'instance:aux-b'))throw Error('order');
    const keys=members.filter((k,i)=>i%2===0).slice(0,256).map(k=>({object:k.object,component:'instance:state'}));
    const requests=keys.map(k=>({...k,pointer:'/n'}));
    let values=[];
    ${mode === 'batch' ? 'for(let i=0;i<256;i+=64)values.push(...ctx.readBatch(requests.slice(i,i+64)));' : 'values=requests.map(k=>ctx.readField(k.object,k.component,k.pointer));'}
    if(values.length!==256 || values.some(v=>v!==0))throw Error('read order');
    const writes=keys.map((k,i)=>({...k,pointer:'/n',value:i+1}));
    ${mode === 'batch' ? 'for(let i=0;i<256;i+=64)ctx.writeBatch(writes.slice(i,i+64));' : 'for(const w of writes)ctx.writeField(w.object,w.component,w.pointer,w.value);'}
    for(let i=0;i<256;i++)if(ctx.readField(keys[i].object,keys[i].component,'/n')!==i+1)throw Error('write visibility');
    ctx.setState({members:members.length,updates:256});
  }};\n`,
  );
  return fixture;
});
function rustCase(crate: string, name: string) {
  const result = spawnSync(
    'cargo',
    [
      'test',
      '--locked',
      '-p',
      crate,
      '--lib',
      name,
      '--',
      '--exact',
      '--nocapture',
    ],
    {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 16 * 1024 * 1024,
    },
  );
  const log = join(scratch, `rust-${artifacts.length}.log`);
  writeFileSync(log, result.stdout + result.stderr);
  artifacts.push(log);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert(
    (result.stdout + result.stderr).includes(`test ${name} ... ok`),
    `Test did not run: ${name}`,
  );
  assert.match(
    result.stdout,
    /test result: ok\. 1 passed; 0 failed; 0 ignored;/u,
  );
  return {
    command: [
      'cargo',
      'test',
      '--locked',
      '-p',
      crate,
      '--lib',
      name,
      '--',
      '--exact',
      '--nocapture',
    ],
    case: name,
    status: 'PASS',
    log,
  };
}
const stable = (checkpoint: unknown) => {
  const { execution_revision, ...state } = checkpoint as {
    execution_revision: string;
    [key: string]: unknown;
  };
  assert.equal(typeof execution_revision, 'string');
  return state;
};
await runEngineGate(
  'R11',
  'r11-runtime-foundation/1',
  'P70-01',
  'IMPLEMENTATION',
  [
    {
      id: 'P70-01-C1',
      run: async () => {
        const checkpoints = [];
        for (const probe of probes) {
          const session = await NativeProjectSession.open(probe.root, binary, {
            observeSdkAccess: true,
          });
          try {
            const reply = await session.advance([[]]);
            assert.equal(reply.failure, null);
            assert.equal(reply.next_tick, 1);
            assert.equal(reply.world_work?.query_candidates_visited, 1027);
            assert.equal(reply.world_work?.full_world_snapshots, 0);
            const checkpoint = stable(await session.checkpoint());
            checkpoints.push(checkpoint);
            const path = join(probe.root, 'probe-result.json');
            writeFileSync(path, JSON.stringify({ reply, checkpoint }) + '\n');
            artifacts.push(path);
          } finally {
            await session.close();
          }
        }
        assert.deepEqual(checkpoints[0], checkpoints[1]);
        const tests = [
          rustCase(
            'ai-game-world',
            'native_components::query::tests::typed_query_is_bounded_indexed_and_returns_independent_pages',
          ),
          rustCase(
            'ai-game-world',
            'native_components::query::tests::typed_query_tracks_safe_points_rollback_restore_and_close',
          ),
        ];
        return {
          objects: 512,
          membership: 1024,
          queryPage: 256,
          queryCandidates: 1027,
          fieldOperations: 256,
          legalRequestChunks: 4,
          chunkEntries: 64,
          scalarBatchEquality: 'PASS',
          tests,
          limitation:
            '256 entries and 64KiB charge are independent limits; oversized single requests are rejected, not claimed supported',
        };
      },
    },
    {
      id: 'P70-01-C2',
      run: () => {
        const tests = [
          'retained_world_tests::native_components_tests::quickjs_batches_are_ordered_atomic_isolated_and_scope_bound',
          'retained_world_tests::native_components_tests::quickjs_batch_result_budget_is_enforced_before_returning_values',
          'retained_world_tests::native_components_charge_read_tests::native_batch_charge_binding_copies_and_duplicate_budget',
          'retained_world_tests::native_components_query_tests::typed_query_binding_rejects_bad_arguments_and_stale_scope',
        ].map((name) => rustCase('ai-game-runtime', name));
        return {
          tests,
          rejections: [
            'SDK_WRITE_DENIED',
            'SDK_SCHEMA_INVALID',
            'SDK_FIELD_MISSING',
            'SDK_VIEW_EXPIRED',
            'SDK_BATCH_LIMIT',
            'SDK_VALUE_LIMIT',
            'SDK_BATCH_RESULT_LIMIT',
          ],
          jsonTextTrap:
            'Existing binding test replaces JSON.parse and JSON.stringify with throwing functions; reads/writes still pass',
        };
      },
    },
    {
      id: 'P70-01-C3',
      run: () => ({
        tests: [
          'native_execution::tests::native_batch_execution_matches_scalar_and_rolls_back_failed_tick',
          'native_execution::tests::native_execution_structure_is_visible_to_next_system_and_reverts_on_failure',
          'native_execution::tests::native_execution_failure_reverts_components_random_state_and_events_together',
          'native_execution::tests::native_checkpoint_resume_preserves_events_rng_empty_objects_and_state',
          'retained_world_tests::native_components_prefab_tests::native_prefab_instances_are_atomic_independent_and_revision_bound',
          'native_execution::work_tests::runtime_work_preserves_failed_candidate_and_conversion_cost_after_authoritative_rollback',
        ].map((name) => rustCase('ai-game-runtime', name)),
        scope:
          'Actual guest/world authority, safe points, atomic Prefab, rollback and resume; solver/external-I/O restoration is not claimed',
      }),
    },
    {
      id: 'P70-01-C4',
      run: async () => {
        const session = await NativeProjectSession.open(fixture.root, binary, {
          observeSdkAccess: true,
          observeTiming: true,
        });
        const samples: NativeAdvance[] = [];
        try {
          for (let tick = 0; tick < 600; tick += 8) {
            const reply = await session.advance(
              fixture.frames.slice(tick, tick + 8),
            );
            assert.equal(reply.failure, null);
            assert.equal(reply.next_tick, tick + 8);
            samples.push(reply);
            const work = reply.world_work;
            assert(work);
            assert(validNativeWorldWork(work, true));
            assert.equal(work.overflowed, false);
            assert.equal(work.full_world_snapshots, 0);
            assert.equal(work.full_world_snapshot_charge_bytes, 0);
            assert.equal(work.query_candidates_visited, 512 * (tick + 8));
            assert.equal(work.type_index_updates, 2048);
            assert.equal(work.staged_component_clones, 512 * (tick + 8));
            assert.equal(work.candidate_validations, 512 * (tick + 8));
            assert.equal(
              work.staged_component_charge_bytes,
              254 * 512 * (tick + 8),
            );
            assert.equal(work.candidate_charge_bytes, 254 * 512 * (tick + 8));
            assert.equal(
              work.projected_component_charge_bytes,
              254 * 512 * (tick + 8),
            );
            assert.equal(work.converted_value_nodes, 16 * 33 * (tick + 8));
            assert.equal(
              work.converted_value_charge_bytes,
              32 * 16 * 33 * (tick + 8),
            );
            assert.equal(reply.work.module_compilations, 16);
            assert.equal(reply.work.module_instantiations, 16 * (tick + 8));
          }
          const checkpoint = await session.checkpoint();
          const path = join(scratch, '600-tick-raw.json.gz');
          writeFileSync(
            path,
            gzipSync(JSON.stringify({ samples, checkpoint })),
          );
          artifacts.push(path);
          const tests = [
            rustCase(
              'ai-game-runtime',
              'native_execution::work_tests::runtime_work_counts_selected_conversion_once_without_full_world_read_or_hidden_module_state',
            ),
          ];
          const counters = samples.at(-1)!.world_work!;
          for (const invalid of [
            { ...counters, converted_value_nodes: -1 },
            { ...counters, version: 'unknown' },
            { ...counters, converted_value_nodes: 1.5 },
            { ...counters, extra: 0 },
            { ...counters, overflowed: true },
          ])
            assert.equal(validNativeWorldWork(invalid, true), false);
          assert.equal(validNativeWorldWork(counters, false), false);
          assert.equal(validNativeWorldWork(undefined, false), true);
          return {
            fixtureHash: createHash('sha256')
              .update(JSON.stringify(fixture.files.map(hashFile)))
              .digest('hex'),
            ticks: 600,
            counters,
            tests,
            raw: path,
            qualification: 'NOT_RUN',
            byteMeaning:
              'Existing conservative value_charge units, not physical allocator or wire bytes; native process wire work is measured separately',
            workBudget:
              '512 component clones/validations and 528 selected numeric conversions per Tick, 512 indexed query candidates; no ordinary Tick full-world snapshot; cold module compilations excluded from warm recompile count',
          };
        } finally {
          await session.close();
        }
      },
    },
  ],
  [
    binary,
    ...nativeRuntimeEvidenceSources(),
    ...fixture.files,
    ...probes.flatMap((p) => p.files),
    'scripts/check-engine-p70-world.ts',
    'scripts/engine/runtime-fixture.ts',
    'scripts/engine/evidence.ts',
    'docs/design/R11-RUNTIME-CONTRACT.json',
  ],
  () => artifacts,
);
