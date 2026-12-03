import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { createNativeAccessFixture } from './r10/native-access-fixture.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { NativeSessionHost } from '../studio/workspace/session-host-service.ts';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeRuntimeClient } from '../studio/runtime-host/adapters/native-runtime-client.ts';
import { nativePreparedRequestWork } from '../studio/compiler/native-prepared-request.ts';

const mode = 'presentation-components/1' as const;
const base = resolve('artifacts/r10-native-presentation-consumer-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-')),
  root = join(output, 'project');
const generated = createNativeAccessFixture(root);
const read = (path: string) =>
  JSON.parse(readFileSync(join(root, path), 'utf8'));
const put = (path: string, value: unknown) =>
  writeFileSync(join(root, path), JSON.stringify(value));
const scene = read('scenes/main.game.json');
scene.objects[0].components.push(
  {
    id: 'instance:transform',
    type: 'core:transform2d',
    enabled: true,
    data: { position: { x: 0, y: 0 }, rotation: 0, scale: { x: 1, y: 1 } },
  },
  {
    id: 'instance:shape',
    type: 'render:shape2d',
    enabled: true,
    data: {
      shape: 'rectangle',
      size: { x: 1, y: 1 },
      color: '#e7b85d',
      layer: 0,
    },
  },
);
scene.objects[511].components.push({
  id: 'instance:camera',
  type: 'render:camera2d',
  enabled: true,
  data: { zoom: 1, primary: true, clearColor: '#000000' },
});
put('scenes/main.game.json', scene);
const manifest = read('scripts/runtime.json');
manifest.builtin_components = [
  'core:transform2d',
  'render:shape2d',
  'render:camera2d',
];
manifest.systems[0].writable.push({
  object: 'fixture:object-0',
  component: 'instance:transform',
});
put('scripts/runtime.json', manifest);
const scriptPath = join(root, 'scripts/work.ts');
writeFileSync(
  scriptPath,
  readFileSync(scriptPath, 'utf8')
    .replace(
      'for (let i=0;',
      "ctx.writeField('fixture:object-0','instance:transform','/position/x',ctx.tick+1);\n  for (let i=0;",
    )
    .replace('}};', "if(ctx.tick===8)throw Error('failed tick');\n}};"),
);
const binary = resolve('target/debug/game-runtime.exe');
const key = { object: 'fixture:object-0', component: 'instance:state-0' };
const records = [];
for (let repetition = 0; repetition < 3; repetition++) {
  const full = await NativeProjectSession.open(root, binary, {
    observe: true,
    render: true,
  });
  let selected: NativeProjectSession | undefined,
    host: NativeSessionHost | undefined;
  try {
    const encodings = nativePreparedRequestWork().encodings;
    const options: NonNullable<
      Parameters<typeof NativeProjectSession.open>[2]
    > = {
      observe: true,
      render: true,
      componentObservation: mode,
    };
    const opening = NativeProjectSession.open(root, binary, options);
    options.componentObservation = undefined;
    selected = await opening;
    assert.equal(
      nativePreparedRequestWork().encodings - encodings,
      repetition === 0 ? 1 : 0,
    );
    host = await NativeSessionHost.open(root, binary, {
      observe: true,
      render: true,
      componentObservation: mode,
    });
    assert.equal(full.observationWork!.residentComponents, 515);
    assert.equal(selected.observationWork!.residentComponents, 3);
    assert.throws(() => selected!.observe([key]), {
      code: 'NATIVE_OBSERVATION_PARTIAL',
    });
    await assert.rejects(host.observe([key]), {
      code: 'NATIVE_OBSERVATION_PARTIAL',
    });
    const compare = async () => {
      assert.deepEqual(
        selected!.renderSnapshot(0, 0)!.payload,
        full.renderSnapshot(0, 0)!.payload,
      );
      assert.deepEqual(
        host!.renderSnapshot(0, 0)!.payload,
        full.renderSnapshot(0, 0)!.payload,
      );
      const expected = full.observe([key]).components;
      assert.deepEqual(
        (await selected!.observeNative([key])).components,
        expected,
      );
      assert.deepEqual((await host!.observeNative([key])).components, expected);
      assert.equal(selected!.observationWork!.residentComponents, 3);
    };
    await compare();
    const frames = Array.from({ length: 4 }, () => []);
    await full.advance(frames);
    const receipt = await selected.advance(frames);
    assert.equal(receipt.component_observation, mode);
    assert.equal(
      (await host.advanceSummary(frames)).component_observation,
      mode,
    );
    await compare();
    const saved = await full.checkpoint();
    assert.deepEqual(await selected.checkpoint(), saved);
    assert.deepEqual(await host.checkpoint(), saved);
    await full.advance(frames);
    await selected.advance(frames);
    await host.advanceSummary(frames);
    await compare();
    assert((await full.advance([[]])).failure);
    assert((await selected.advance([[]])).failure);
    assert((await host.advanceSummary([[]])).failure);
    await compare();
    assert.equal((await selected.observeNative([key])).failed, true);
    const { session, revision, tick } = selected.observe([]);
    const old = { session, revision, tick };
    const invalidSave = structuredClone(saved) as { components: unknown[] };
    invalidSave.components.push(invalidSave.components[0]);
    await assert.rejects(selected.restore(invalidSave), {
      code: 'NATIVE_PROJECTION_INVALID',
    });
    await assert.rejects(host.restore(invalidSave), {
      code: 'NATIVE_PROJECTION_INVALID',
    });
    assert.equal(selected.tick, 8);
    await compare();
    await full.restore(saved);
    await selected.restore(saved);
    await host.restore(saved);
    await assert.rejects(selected.observeNative([key], old), {
      code: 'NATIVE_OBSERVATION_CONFLICT',
    });
    assert.equal((await selected.observeNative([key])).failed, false);
    await compare();
    records.push({
      repetition,
      fullResident: full.observationWork!.residentComponents,
      selectedResident: selected.observationWork!.residentComponents,
      restoreTick: selected.tick,
      hostTick: host.renderSnapshot(1, 0)!.tick,
    });
  } finally {
    await Promise.all([full.close(), selected?.close(), host?.close()]);
  }
}

const initial = {
  tick: 0,
  objects: ['fixture:object'],
  components: [
    [
      { object: 'fixture:object', component: 'instance:custom' },
      { component_type: 'fixture:state', value: { n: 1 } },
    ],
  ],
};
const project = (value: unknown) =>
  NativeWorldProjection.fromTransferredCheckpoint(value, true);
assert.equal(project(initial).residency.residentComponents, 0);
for (const bad of [
  { ...initial, components: [...initial.components, ...initial.components] },
  {
    ...initial,
    components: [
      [
        initial.components[0]![0],
        { component_type: 'fixture:state', value: { n: Infinity } },
      ],
    ],
  },
  {
    ...initial,
    components: [
      [
        initial.components[0]![0],
        { component_type: 'fixture:state', value: 'x'.repeat(65536) },
      ],
    ],
  },
])
  assert.throws(() => project(bad), { code: 'NATIVE_PROJECTION_INVALID' });
const projection = project(initial);
assert.throws(
  () =>
    projection.applyRecords([
      {
        world: {
          component_format: 'component-records/1',
          tick: 1,
          objects: [],
          components: [
            [
              'fixture:object',
              'instance:custom',
              'fixture:state',
              true,
              { n: 2 },
            ],
          ],
        },
      },
    ]),
  { code: 'NATIVE_PROJECTION_INVALID' },
);
assert.equal(projection.tick, 0);
assert.throws(
  () =>
    project({
      tick: 0,
      objects: ['fixture:object'],
      components: Array.from({ length: 1500 }, (_, i) => [
        { object: 'fixture:object', component: `instance:custom-${i}` },
        { component_type: 'fixture:state', value: { text: 'x'.repeat(8000) } },
      ]),
    }),
  { code: 'NATIVE_PROJECTION_INVALID' },
);

// A Worker retained for the selected consumer must never become a full consumer
// merely by reusing its workerData; pool identity includes the selection.
const fullHost = await NativeSessionHost.open(root, binary, {
  observe: true,
  render: true,
});
try {
  assert.equal((await fullHost.observe([key])).components.length, 1);
  assert.equal(
    (await fullHost.advanceSummary([[]])).component_observation,
    undefined,
  );
} finally {
  await fullHost.close();
}

// A partial consumer also rejects accidental full-mode replies and malformed
// selected values, keeping its last published Tick before terminating transport.
for (const fault of ['mode', 'custom', 'restore-mode'] as const) {
  const client = new NativeRuntimeClient({
    executable: binary,
    projectRoot: root,
  });
  const session = await NativeProjectSession.open(root, binary, {
    observe: true,
    render: true,
    componentObservation: mode,
    client,
  });
  try {
    const checkpoint = await session.checkpoint();
    const request = client.request.bind(client);
    client.request = async (...args: Parameters<typeof request>) => {
      const result = await request(...args);
      if (
        (args[0] as { op?: string }).op === 'restore' &&
        fault === 'restore-mode'
      ) {
        delete (result as { component_observation?: string })
          .component_observation;
      }
      if ((args[0] as { op?: string }).op === 'advance') {
        const receipt = result as {
          component_observation?: string;
          ticks: Array<{ world: { components: unknown[][] } }>;
        };
        if (fault === 'mode') delete receipt.component_observation;
        else
          receipt.ticks[0]!.world.components.push([
            'fixture:object-0',
            'instance:bad',
            'fixture:state',
            true,
            { n: 1 },
          ]);
      }
      return result as never;
    };
    await assert.rejects(
      fault === 'restore-mode'
        ? session.restore(checkpoint)
        : session.advance([[]]),
      {
        code:
          fault !== 'custom'
            ? 'NATIVE_LIFECYCLE_RESPONSE'
            : 'NATIVE_PROJECTION_INVALID',
      },
    );
    await client.closed;
    assert.equal(session.tick, 0);
  } finally {
    await session.close();
  }
}
const sources = [
  'docs/testing/R10-NATIVE-PRESENTATION-CONSUMER-v1.json',
  'scripts/check-r10-native-presentation-consumer.ts',
  'studio/presentation/native-world-projection.ts',
  'studio/resource-validation/native-component-value.ts',
  'studio/resource-validation/native-immutable-data.ts',
  'studio/runtime-host/native-project-session.ts',
  'studio/compiler/native-project-loader.ts',
  'studio/runtime-host/native-session-host.ts',
  'studio/workspace/runtime-session-worker.ts',
  'studio/workspace/runtime-control-service.ts',
  binary,
  ...generated.map((path) => join(root, path)),
];
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      status: 'PASS',
      qualification: 'NOT_RUN',
      records,
      coldValidation: true,
      faultRejection: true,
      hashes: Object.fromEntries(
        sources.map((path) => [
          path,
          createHash('sha256').update(readFileSync(path)).digest('hex'),
        ]),
      ),
    },
    null,
    2,
  ),
);
console.log('PASS native presentation consumer:', output);
