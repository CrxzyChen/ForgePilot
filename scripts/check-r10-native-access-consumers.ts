import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const evidence = resolve('artifacts/r10-native-access-work-v5');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const project = join(output, 'project');
const generated = createNativeAccessFixture(project);
const args = process.argv.slice(2);
assert(
  args.length === 0 || (args.length === 1 && args[0] === '--release'),
  'Expected no arguments or --release',
);
const buildProfile = args.length ? 'release' : 'debug';
const binary = resolve(`target/${buildProfile}/game-runtime.exe`);
const hash = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
const files = [
  binary,
  ...nativeRuntimeEvidenceSources(),
  'crates/engine-runtime/src/native_session/wire.rs',
  'crates/engine-world/src/native_components.rs',
  'crates/engine-script-quickjs/src/world_bindings/binding.rs',
  'crates/engine-world/src/native_components/single_write.rs',
  'docs/testing/R10-NATIVE-ROOT-WRITE-v1.json',
  'crates/engine-world/src/native_components/delta_selection.rs',
  'crates/engine-runtime/src/native_execution.rs',
  'crates/engine-runtime/src/native_session.rs',
  ...generated.map((p) => join(project, p)),
  'scripts/r10/native-access-fixture.ts',
  'scripts/check-r10-native-access-consumers.ts',
  'docs/testing/R10-NATIVE-ACCESS-WORK-v5.json',
  'studio/runtime-host/native-project-session.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/compiler/native-definition-cache.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
];
const fingerprint = () =>
  Object.fromEntries(
    [...new Set(files.map((file) => resolve(file)))]
      .sort()
      .map((p) => [
        p,
        createHash('sha256').update(readFileSync(p)).digest('hex'),
      ]),
  );
const hashes = fingerprint();
let expected: unknown;
let expectedDeltas: unknown;
let expectedResumed: unknown;
const pids = new Set<number>();
const expectedAccess = (ticks: number) => ({
  version: 'native-sdk-access-counters/1',
  read_field: 2048 * ticks,
  write_field: 256 * ticks,
  read_batch: 0,
  write_batch: 0,
  read_view: 0,
  view_read: 0,
  overflowed: false,
});
const runs = [];
for (let repetition = 0; repetition < 3; repetition++)
  for (const consumer of ['none', 'complete', 'presentation'] as const)
    for (const batch of [1, 8])
      for (const observeSdkAccess of [false, true]) {
        const observe = consumer !== 'none';
        const presentation = consumer === 'presentation';
        const session = await NativeProjectSession.open(project, binary, {
          observe,
          observeSdkAccess,
          ...(presentation
            ? { componentObservation: 'presentation-components/1' as const }
            : {}),
        });
        const nativePid = session.pid!;
        try {
          assert.equal(session.transportWork.dispatchedRequests, 1);
          assert.equal(typeof session.pid, 'number');
          assert(!pids.has(session.pid!));
          pids.add(session.pid!);
          const deltas: unknown[] = [];
          const counts = [];
          for (let tick = 0; tick < 32; tick += batch) {
            const before = session.transportWork;
            const inputs = Array.from({ length: batch }, () => []);
            const receipt = await session.advance(inputs);
            assert.equal(receipt.failure, null);
            assert.deepEqual(
              receipt.sdk_access_work,
              observeSdkAccess ? expectedAccess(tick + batch) : undefined,
            );
            assert.equal(
              receipt.component_observation,
              presentation ? 'presentation-components/1' : undefined,
            );
            assert.deepEqual(receipt.work, {
              module_compilations: 1,
              module_instantiations: tick + batch,
              system_calls: tick + batch,
            });
            const wire = Buffer.byteLength(
              JSON.stringify({
                protocol: 'native-session/6',
                command: {
                  op: 'advance',
                  request: {
                    protocol: 'native-session/6',
                    session: receipt.session,
                    revision: receipt.revision,
                    sequence: receipt.sequence,
                    expected_tick: tick,
                    ticks: batch,
                    inputs,
                  },
                },
              }) + '\n',
            );
            assert.equal(
              session.transportWork.dispatchedBytes - before.dispatchedBytes,
              wire,
            );
            assert.equal(
              session.transportWork.dispatchedRequests -
                before.dispatchedRequests,
              1,
            );
            for (const value of receipt.ticks) {
              const { world } = value as {
                world: {
                  component_format: string;
                  components: unknown[][];
                  objects: unknown[];
                  transforms2d: unknown[];
                  object_metadata: unknown[];
                  transform_computations: number;
                };
              };
              assert.equal(world.component_format, 'component-records/1');
              assert.equal('types' in world, false);
              assert.equal('enabled' in world, false);
              assert.equal(world.components.length, presentation ? 0 : 256);
              for (const row of world.components) {
                assert.equal(row.length, 5);
                assert.equal(typeof row[0], 'string');
                assert.equal(typeof row[1], 'string');
                assert.equal(typeof row[2], 'string');
                assert.equal(typeof row[3], 'boolean');
                assert.ok(row[4] && typeof row[4] === 'object');
              }
              assert.deepEqual(world.objects, []);
              assert.deepEqual(world.transforms2d, []);
              assert.deepEqual(world.object_metadata, []);
              assert.equal(world.transform_computations, 0);
            }
            deltas.push(...receipt.ticks);
            counts.push({
              tick: receipt.next_tick,
              work: receipt.work,
              sdkAccess: receipt.sdk_access_work,
              wire,
            });
          }
          assert.deepEqual(
            session.observationWork &&
              (({ residentComponents, residentComponentBytes, ...work }) => {
                assert.equal(residentComponents, presentation ? 0 : 512);
                assert.equal(residentComponentBytes === 0, presentation);
                return work;
              })(session.observationWork),
            observe
              ? {
                  components: presentation ? 0 : 256 * (32 / batch),
                  reusedImmutableComponents: presentation ? 0 : 512,
                  records: 512,
                  matrices: 512,
                }
              : null,
          );
          const checkpoint = await session.checkpoint();
          const typed = checkpoint as {
            tick: number;
            components: Array<
              [
                unknown,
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
          assert.equal(typed.tick, 32);
          assert.equal(typed.components.length, 512);
          for (const [, { value }] of typed.components) {
            assert.equal(value.updates, value.value < 256 ? 32 : 0);
            assert.deepEqual(value.sample, { x: 1, y: 2, z: 3 });
            assert.equal(value.label, 'neutral');
            assert.equal(value.enabled, true);
          }
          if (!expected) {
            expected = checkpoint;
            expectedDeltas = deltas;
          }
          assert.deepEqual(checkpoint, expected);
          assert.deepEqual(
            deltas,
            presentation
              ? (
                  expectedDeltas as Array<{ world: Record<string, unknown> }>
                ).map((value) => ({
                  ...value,
                  world: { ...value.world, components: [] },
                }))
              : expectedDeltas,
          );
          const selected = await session.observeNative([
            { object: 'fixture:object-0', component: 'instance:state-0' },
            { object: 'fixture:object-511', component: 'instance:state-511' },
          ]);
          assert.deepEqual(
            selected.components.map((row) => row.component?.value),
            [
              typed.components.find(
                ([key]) =>
                  (key as { object: string }).object === 'fixture:object-0',
              )![1].value,
              typed.components.find(
                ([key]) =>
                  (key as { object: string }).object === 'fixture:object-511',
              )![1].value,
            ],
          );
          const previousSession = selected.session;
          await session.restore(checkpoint);
          const resumedCounts = [];
          for (let tick = 32; tick < 40; tick += batch) {
            const receipt = await session.advance(
              Array.from({ length: batch }, () => []),
            );
            assert.equal(receipt.failure, null);
            assert.notEqual(receipt.session, previousSession);
            assert.deepEqual(
              receipt.sdk_access_work,
              observeSdkAccess ? expectedAccess(tick + batch - 32) : undefined,
            );
            assert.deepEqual(receipt.work, {
              module_compilations: 1,
              module_instantiations: tick + batch - 32,
              system_calls: tick + batch - 32,
            });
            resumedCounts.push({
              tick: receipt.next_tick,
              work: receipt.work,
              sdkAccess: receipt.sdk_access_work,
            });
          }
          const resumed = await session.checkpoint();
          if (!expectedResumed) expectedResumed = resumed;
          assert.deepEqual(resumed, expectedResumed);
          const resumedTyped = resumed as typeof typed;
          assert.equal(resumedTyped.tick, 40);
          for (const [, { value }] of resumedTyped.components)
            assert.equal(value.updates, value.value < 256 ? 40 : 0);
          runs.push({
            repetition,
            observeSdkAccess,
            resumedCounts,
            resumedCheckpointHash: hash(resumed),
            consumer,
            observe,
            batch,
            pid: session.pid,
            counts,
            transport: session.transportWork,
            observation: session.observationWork,
            checkpointHash: hash(checkpoint),
            deltaHash: hash(deltas),
          });
        } finally {
          await session.close();
        }
        assert.equal(session.observationWork, null);
        assert.throws(() => process.kill(nativePid, 0), { code: 'ESRCH' });
      }
assert.deepEqual(fingerprint(), hashes);
const report = JSON.stringify(
  {
    correctness: 'PASS',
    qualification: 'NOT_RUN',
    output,
    runs,
    buildProfile,
    binary,
    hashes,
    hashesVerified: true,
  },
  null,
  2,
);
writeFileSync(join(output, 'result.json'), report);
writeFileSync(join(evidence, 'result.json'), report);
console.log(
  'PASS representative access work: 36 processes, diagnostic on/off, Tick 32/40 restore parity',
  output,
);
