import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const evidence = resolve('artifacts/r10-native-access-work-v3');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const project = join(output, 'project');
const generated = createNativeAccessFixture(project);
const binary = resolve('target/debug/game-runtime.exe');
const hash = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');
let expected: unknown;
let expectedDeltas: unknown;
const runs = [];
for (let repetition = 0; repetition < 3; repetition++)
  for (const observe of [false, true])
    for (const batch of [1, 8]) {
      const session = await NativeProjectSession.open(project, binary, {
        observe,
      });
      try {
        assert.equal(session.transportWork.dispatchedRequests, 1);
        const deltas: unknown[] = [];
        const counts = [];
        for (let tick = 0; tick < 32; tick += batch) {
          const before = session.transportWork;
          const inputs = Array.from({ length: batch }, () => []);
          const receipt = await session.advance(inputs);
          assert.equal(receipt.failure, null);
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
            assert.equal(world.components.length, 256);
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
          counts.push({ tick: receipt.next_tick, work: receipt.work, wire });
        }
        assert.deepEqual(
          session.observationWork &&
            (({ residentComponents, residentComponentBytes, ...work }) => {
              assert.equal(residentComponents, 512);
              assert.ok(residentComponentBytes > 0);
              return work;
            })(session.observationWork),
          observe
            ? {
                components: 256 * (32 / batch),
                reusedImmutableComponents: 512,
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
        assert.deepEqual(deltas, expectedDeltas);
        runs.push({
          repetition,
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
    }
const files = [
  binary,
  'crates/engine-runtime/src/native_session/wire.rs',
  ...generated.map((p) => join(project, p)),
  'scripts/r10/native-access-fixture.ts',
  'scripts/check-r10-native-access-work.ts',
  'docs/testing/R10-NATIVE-ACCESS-WORK-v3.json',
  'studio/runtime-host/native-project-session.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/compiler/native-definition-cache.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/adapters/native-runtime-client.ts',
];
const report = JSON.stringify(
  {
    correctness: 'PASS',
    qualification: 'NOT_RUN',
    output,
    runs,
    hashes: Object.fromEntries(
      files.map((p) => [
        p,
        createHash('sha256').update(readFileSync(p)).digest('hex'),
      ]),
    ),
  },
  null,
  2,
);
writeFileSync(join(output, 'result.json'), report);
writeFileSync(join(evidence, 'result.json'), report);
console.log(
  'PASS representative access work: 12 processes, 512 objects, observer on/off, 1/8 Tick parity',
  output,
);
