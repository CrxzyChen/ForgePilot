import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

assert(
  process.argv.length === 2 ||
    (process.argv.length === 3 && process.argv[2] === '--restore'),
);
const restore = process.argv[2] === '--restore';
const version = restore ? 'v3' : 'v2';
const base = resolve(`artifacts/r10-native-batch-root-consumers-${version}`);
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const modes = ['scalar-root', 'batch-root'] as const;
const files = [
  binary,
  ...nativeRuntimeEvidenceSources(),
  'scripts/check-r10-native-batch-root-consumers.ts',
  'scripts/r10/native-access-fixture.ts',
  'docs/testing/R10-NATIVE-BATCH-ROOT-CONSUMERS-v2.json',
  ...(restore ? ['docs/testing/R10-NATIVE-BATCH-ROOT-CONSUMERS-v3.json'] : []),
  'crates/engine-world/src/native_components.rs',
  'crates/engine-world/src/native_components/single_write.rs',
  'crates/engine-script-quickjs/src/world_bindings/batch_binding.rs',
  'studio/runtime-host/native-project-session.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
];
for (const mode of modes) {
  const project = join(output, mode);
  files.push(
    ...createNativeAccessFixture(project).map((p) => join(project, p)),
  );
  writeFileSync(
    join(project, 'scripts/work.ts'),
    `export const update = { onFixedUpdate(ctx) {
    const writes=[];
    for(let i=0;i<256;i++) {
      const object='fixture:object-'+i, component='instance:state-'+i;
      let state;
      for(let read=0;read<8;read++) {
        state=ctx.readField(object,component,'');
        if(state.updates!==ctx.tick || state.sample.z!==3 || state.label!=='neutral')throw Error('incorrect read');
      }
      state.updates++;
      ${mode === 'scalar-root' ? "ctx.writeField(object,component,'',state);" : "writes.push({object,component,pointer:'',value:state});"}
    }
    ${
      mode === 'batch-root'
        ? `
      if(ctx.tick===0) {
        let rejected=false;
        try {ctx.writeBatch(writes);} catch(error) {if(error.code!=='SDK_VALUE_LIMIT')throw error; rejected=true;}
        if(!rejected)throw Error('oversized request unexpectedly accepted');
        for(const write of writes)if(ctx.readField(write.object,write.component,'/updates')!==0)throw Error('partial oversized write');
      }
      for(let start=0;start<writes.length;start+=32)ctx.writeBatch(writes.slice(start,start+32));
    `
        : ''
    }
  }};`,
  );
}
const sha = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fingerprint = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const hashes = fingerprint();
const expected = new Map<string, unknown>();
let common: unknown;
const revisions = new Set<string>();
const runs: unknown[] = [];
const restorations: unknown[] = [];
let failure: unknown;
let failed = false;
try {
  for (const mode of modes)
    for (let repetition = 0; repetition < 3; repetition++)
      for (const consumer of ['none', 'complete', 'presentation'] as const)
        for (const batch of [1, 8]) {
          const session = await NativeProjectSession.open(
            join(output, mode),
            binary,
            {
              observe: consumer !== 'none',
              ...(consumer === 'presentation'
                ? { componentObservation: 'presentation-components/1' as const }
                : {}),
            },
          );
          try {
            for (let tick = 0; tick < 32; tick += batch) {
              const receipt = await session.advance(
                Array.from({ length: batch }, () => []),
              );
              assert.equal(receipt.failure, null);
              assert.equal(receipt.next_tick, tick + batch);
              assert.deepEqual(receipt.work, {
                module_compilations: 1,
                module_instantiations: tick + batch,
                system_calls: tick + batch,
              });
              for (const record of receipt.ticks) {
                const world = (record as { world: { components: unknown[] } })
                  .world;
                assert.equal(
                  world.components.length,
                  consumer === 'presentation' ? 0 : 256,
                );
              }
            }
            const checkpoint = (await session.checkpoint()) as {
              execution_revision: string;
              tick: number;
              components: Array<
                [
                  { object: string; component: string },
                  {
                    value: {
                      value: number;
                      updates: number;
                      sample: unknown;
                      label: string;
                      enabled: boolean;
                    };
                  },
                ]
              >;
            };
            assert.equal(checkpoint.tick, 32);
            assert.equal(checkpoint.components.length, 512);
            for (const [, { value }] of checkpoint.components) {
              assert.equal(value.updates, value.value < 256 ? 32 : 0);
              assert.deepEqual(value.sample, { x: 1, y: 2, z: 3 });
              assert.equal(value.label, 'neutral');
              assert.equal(value.enabled, true);
            }
            if (!expected.has(mode)) expected.set(mode, checkpoint);
            assert.deepEqual(checkpoint, expected.get(mode));
            const { execution_revision, ...state } = checkpoint;
            assert.equal(typeof execution_revision, 'string');
            assert(execution_revision.length > 0);
            revisions.add(execution_revision);
            common ??= state;
            assert.deepEqual(state, common);
            const observed = await session.observeNative([
              { object: 'fixture:object-0', component: 'instance:state-0' },
              { object: 'fixture:object-511', component: 'instance:state-511' },
            ]);
            for (const row of observed.components)
              assert.deepEqual(
                row.component?.value,
                checkpoint.components.find(
                  ([key]) =>
                    key.object === row.key.object &&
                    key.component === row.key.component,
                )?.[1].value,
              );
            if (restore) {
              const writerPid = session.pid;
              for (let tick = 32; tick < 40; tick += batch) {
                const receipt = await session.advance(
                  Array.from({ length: batch }, () => []),
                );
                assert.equal(receipt.failure, null);
                assert.equal(receipt.next_tick, tick + batch);
              }
              const uninterrupted = await session.checkpoint();
              await session.close();
              assert.equal(session.observationWork, null);
              const reader = await NativeProjectSession.open(
                join(output, mode),
                binary,
                {
                  observe: consumer !== 'none',
                  ...(consumer === 'presentation'
                    ? {
                        componentObservation:
                          'presentation-components/1' as const,
                      }
                    : {}),
                },
              );
              try {
                await reader.restore(checkpoint);
                const readerPid = reader.pid;
                assert.equal(typeof readerPid, 'number');
                assert.notEqual(readerPid, writerPid);
                assert.deepEqual(await reader.checkpoint(), checkpoint);
                for (let tick = 32; tick < 40; tick += batch) {
                  const receipt = await reader.advance(
                    Array.from({ length: batch }, () => []),
                  );
                  assert.equal(receipt.failure, null);
                  assert.equal(receipt.next_tick, tick + batch);
                }
                const continued = await reader.checkpoint();
                assert.deepEqual(continued, uninterrupted);
                restorations.push({
                  mode,
                  repetition,
                  consumer,
                  batch,
                  writerPid,
                  readerPid,
                  savedTick: 32,
                  finalTick: 40,
                  checkpointHash: sha(checkpoint),
                  continuedHash: sha(continued),
                });
              } finally {
                await reader.close();
              }
              assert.equal(reader.observationWork, null);
            }
            runs.push({
              mode,
              repetition,
              consumer,
              batch,
              pid: session.pid,
              executionRevision: execution_revision,
              checkpointHash: sha(checkpoint),
              stateHash: sha(state),
            });
          } finally {
            await session.close();
          }
          assert.equal(session.observationWork, null);
        }
  assert.equal(runs.length, 36);
  assert.equal(restorations.length, restore ? 36 : 0);
  assert.equal(revisions.size, 2);
  assert.deepEqual(fingerprint(), hashes);
} catch (error) {
  failed = true;
  failure = error;
}
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: failed ? 'FAIL' : 'PASS',
      qualification: 'NOT_RUN',
      runs,
      restorations,
      notRun: 36 - runs.length,
      hashes,
      hashesVerified: JSON.stringify(fingerprint()) === JSON.stringify(hashes),
      error:
        failure instanceof Error
          ? { message: failure.message, stack: failure.stack }
          : failure,
    },
    null,
    2,
  ),
);
if (failed) throw failure;
console.log('PASS native scalar/batch root SDK consumers', output);
