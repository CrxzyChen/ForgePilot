import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { type NativeWorldChanges } from '../studio/contracts/session-data.ts';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';

const parent = resolve('artifacts/r10-native-observation-report-v1');
mkdirSync(parent, { recursive: true });
const output = mkdtempSync(join(parent, 'run-'));
const root = join(output, 'project');
createNativeAccessFixture(root);
const executable = resolve('target/release/game-runtime.exe');
const files = [
  'scripts/check-r10-native-observation-report.ts',
  'scripts/r10/native-access-fixture.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/presentation/native-object-projection.ts',
  'studio/presentation/native-transform3d-projection.ts',
  'studio/runtime-host/native-project-session.ts',
  'docs/testing/R10-NATIVE-OBSERVATION-REPORT-v1.json',
  executable,
];
const hashes = () =>
  Object.fromEntries(
    files.map((p) => [
      p,
      createHash('sha256').update(readFileSync(p)).digest('hex'),
    ]),
  );
const before = hashes();
let emitted = { reports: 0, components: 0, objects: 0, objectStates: 0 };
const originals = {
  applyRecords: Object.getOwnPropertyDescriptor(
    NativeWorldProjection.prototype,
    'applyRecords',
  )!.value as NativeWorldProjection['applyRecords'],
  applyTransferredRecords: Object.getOwnPropertyDescriptor(
    NativeWorldProjection.prototype,
    'applyTransferredRecords',
  )!.value as NativeWorldProjection['applyTransferredRecords'],
};
for (const method of ['applyRecords', 'applyTransferredRecords'] as const) {
  NativeWorldProjection.prototype[method] = function (
    this: NativeWorldProjection,
    ...args: unknown[]
  ) {
    const result = Reflect.apply(originals[method], this, args) as
      | NativeWorldChanges
      | undefined;
    if (result) {
      emitted.reports++;
      emitted.components += result.components.length;
      emitted.objects += result.objects.length;
      emitted.objectStates += result.objectStates?.length ?? 0;
    }
    return result;
  } as (typeof originals)[typeof method];
}
const records: unknown[] = [];
const checkpoints: unknown[] = [];
try {
  for (const transfer of [false, true])
    for (const render of [false, true]) {
      const session = await NativeProjectSession.open(root, executable, {
        observe: true,
        render,
      });
      try {
        emitted = { reports: 0, components: 0, objects: 0, objectStates: 0 };
        const frames = Array.from({ length: 8 }, () => []);
        const advanced = transfer
          ? JSON.parse(
              (await session.advanceForHost(frames, true)).nativeFrame!,
            ).result
          : await session.advance(frames);
        assert.equal(advanced.failure, null);
        assert.equal(advanced.ticks.length, 8);
        assert.equal(advanced.next_tick, 8);
        const saved = await session.checkpoint();
        checkpoints.push(saved);
        const observed = session.observe(
          [0, 255, 511].map((i) => ({
            object: `fixture:object-${i}`,
            component: `instance:state-${i}`,
          })),
        );
        assert.deepEqual(
          observed.components.map(
            (c) => (c.component!.value as { updates: number }).updates,
          ),
          [8, 8, 0],
        );
        records.push({
          transfer,
          render,
          ...emitted,
          detailedTicks: advanced.ticks.length,
        });
      } finally {
        await session.close();
      }
    }
} finally {
  NativeWorldProjection.prototype.applyRecords = originals.applyRecords;
  NativeWorldProjection.prototype.applyTransferredRecords =
    originals.applyTransferredRecords;
}
for (const value of checkpoints) assert.deepEqual(value, checkpoints[0]);

const object = 'fixture:object',
  component = 'instance:state';
const matrix2d = [1, 0, 0, 1, 0, 0],
  matrix3d = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
const metadata = (version: number) => ({
  local: {
    name: 'Object',
    parent: null,
    enabled: true,
    visible: true,
    order: 0,
  },
  effective: { enabled: true, visible: true },
  version,
});
const make = () => {
  const p = new NativeWorldProjection({
    tick: 0,
    objects: [object],
    components: [
      [
        { object, component },
        {
          component_type: 'fixture:state',
          enabled: true,
          value: { updates: 0 },
        },
      ],
    ],
  });
  p.installObjectState(
    { [object]: metadata(0) },
    { [object]: matrix2d },
    { [object]: matrix3d },
  );
  return p;
};
const receipt = (tick: number) => ({
  world: {
    tick,
    component_format: 'component-records/1',
    objects: [],
    components: [[object, component, 'fixture:state', true, { updates: tick }]],
    object_metadata: [[object, metadata(tick)]],
    transforms2d: [[object, [1, 0, 0, 1, tick, 0]]],
    transform_computations: 1,
    transforms3d: [[object, [1, 0, 0, tick, 0, 1, 0, 0, 0, 0, 1, 0]]],
    transform3d_computations: 1,
  },
});
const reported = make(),
  silent = make(),
  batch = [receipt(1), receipt(2)];
reported.applyRecords(structuredClone(batch));
const noReport = silent.applyRecords(batch, false);
assert.deepEqual(
  silent.observe([{ object, component }]),
  reported.observe([{ object, component }]),
);
assert.deepEqual(
  silent.objectPresentation(object),
  reported.objectPresentation(object),
);
const saved = silent.observe([{ object, component }]),
  presentation = silent.objectPresentation(object);
const invalid = [receipt(3), receipt(4)];
invalid[1]!.world.transform3d_computations = -1;
assert.throws(() => silent.applyRecords(invalid, false), {
  code: 'NATIVE_PROJECTION_INVALID',
});
assert.equal(silent.tick, 2);
assert.deepEqual(silent.observe([{ object, component }]), saved);
assert.deepEqual(silent.objectPresentation(object), presentation);
(batch[1]!.world.components[0]![4] as { updates: number }).updates = 999;
(saved.components[0]!.component!.value as { updates: number }).updates = 777;
assert.equal(
  (
    silent.observe([{ object, component }]).components[0]!.component!.value as {
      updates: number;
    }
  ).updates,
  2,
);
const after = hashes();
const changed = files.filter((p) => before[p] !== after[p]);
const checks = records as Array<{
  render: boolean;
  reports: number;
  components: number;
}>;
const passed =
  changed.length === 0 &&
  noReport === undefined &&
  checks.every(
    (r) =>
      r.reports === (r.render ? 1 : 0) && r.components === (r.render ? 256 : 0),
  );
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      result: passed ? 'PASS' : 'FAIL',
      qualification: 'NOT_RUN',
      records,
      explicitNoReportReturned: noReport === undefined,
      checkpointEquality: true,
      atomicLateRejection: true,
      inputAndObservationIsolation: true,
      hashesVerified: changed.length === 0,
      changed,
      hashes: before,
    },
    null,
    2,
  ),
);
console.log(
  JSON.stringify({ result: passed ? 'PASS' : 'FAIL', output, records }),
);
assert(passed, 'Headless sessions still materialize unused rendering reports');
