import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { cpus, release, platform } from 'node:os';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';

const evidence = resolve('artifacts/r10-native-measurement-v2');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const project = join(output, 'project');
for (const path of ['scripts', 'scenes', 'capabilities'])
  mkdirSync(join(project, path), { recursive: true });
const objects = Array.from({ length: 512 }, (_, i) => ({
  id: `fixture:object-${i}`,
  name: `Object ${i}`,
  enabled: true,
  parentId: null,
  order: i,
  components: [
    {
      id: `instance:state-${i}`,
      type: 'fixture:state',
      enabled: true,
      data: {
        value: i,
        updates: 0,
        sample: { x: 1, y: 2, z: 3 },
        label: 'neutral',
        enabled: true,
      },
    },
  ],
}));
const files: Record<string, unknown> = {
  'scenes/main.game.json': {
    schemaVersion: '2.0.0-alpha.1',
    id: 'fixture:scene',
    name: 'Native SDK work',
    space: '2d',
    objects,
  },
  'capabilities/components.json': {
    schemaVersion: '2.0.0-alpha.1',
    components: [
      {
        type: 'fixture:state',
        label: 'State',
        fields: [
          { name: 'value', type: 'number', default: 0 },
          { name: 'updates', type: 'number', default: 0 },
          { name: 'sample', type: 'vec3', default: { x: 1, y: 2, z: 3 } },
          { name: 'label', type: 'string', default: 'neutral' },
          { name: 'enabled', type: 'boolean', default: true },
        ],
      },
    ],
  },
  'scripts/runtime.json': {
    version: 'game-project/5',
    builtin_components: [],
    prefabs: [],
    scene: 'scenes/main.game.json',
    registry: 'capabilities/components.json',
    seed: 7,
    input_actions: {},
    modules: [{ id: 'fixture:module', source: 'scripts/work.ts' }],
    systems: [
      {
        id: 'fixture:work',
        module: 'fixture:module',
        export: 'update',
        object_namespace: null,
        writable: objects
          .slice(0, 256)
          .map((o) => ({ object: o.id, component: o.components[0]!.id })),
      },
    ],
  },
};
for (const [path, value] of Object.entries(files))
  writeFileSync(join(project, path), JSON.stringify(value));
writeFileSync(
  join(project, 'scripts/work.ts'),
  `export const update = { onFixedUpdate(ctx) {
  for (let i=0;i<256;i++) {
    const object='fixture:object-'+i, component='instance:state-'+i;
    let state;
    for(let read=0;read<8;read++) {
      state=ctx.readField(object,component,'');
      if(state.updates!==ctx.tick || state.sample.z!==3 || state.label!=='neutral')throw Error('incorrect read');
    }
    ctx.writeField(object,component,'/updates',state.updates+1);
  }
}};`,
);
const binary = resolve(
  `target/release/game-runtime${process.platform === 'win32' ? '.exe' : ''}`,
);
function percentile(samples: number[], p: number): number {
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * p) - 1)]!;
}
const runs = [];
for (let run = 0; run < 3; run++) {
  const started = performance.now();
  const session = await NativeProjectSession.open(project, binary, {
    observe: true,
  });
  const coldOpenMs = performance.now() - started;
  const samples: number[] = [];
  try {
    const warmup = performance.now() + 10_000;
    while (performance.now() < warmup) {
      const receipt = await session.advance([[]]);
      assert.equal(receipt.failure, null);
    }
    const sampleStarted = performance.now();
    const until = sampleStarted + 60_000;
    while (performance.now() < until) {
      const begin = performance.now();
      const receipt = await session.advance([[]]);
      samples.push(performance.now() - begin);
      assert.equal(receipt.failure, null);
      const tick = receipt.ticks[0] as { world: { components: unknown[] } };
      assert.equal(tick.world.components.length, 256);
    }
    const sampleElapsedMs = performance.now() - sampleStarted;
    assert(samples.length > 0);
    assert(sampleElapsedMs >= 60_000);
    const snapshot = (await session.checkpoint()) as {
      tick: number;
      components: Array<
        [{ object: string }, { value: { updates: number; value: number } }]
      >;
    };
    assert.equal(snapshot.components.length, 512);
    for (const [, data] of snapshot.components)
      assert.equal(
        data.value.updates,
        data.value.value < 256 ? snapshot.tick : 0,
      );
    const result = {
      run,
      pid: session.pid,
      sessionIdentity: session.observe([]),
      coldOpenMs,
      sampleElapsedMs,
      ticks: session.tick,
      samples,
      medianMs: percentile(samples, 0.5),
      p95Ms: percentile(samples, 0.95),
      p99Ms: percentile(samples, 0.99),
      maxMs: Math.max(...samples),
    };
    runs.push(result);
    console.log(
      JSON.stringify({
        run,
        samples: samples.length,
        coldOpenMs,
        medianMs: result.medianMs,
        p95Ms: result.p95Ms,
      }),
    );
  } finally {
    await session.close();
  }
}
const hashes = Object.fromEntries(
  [
    binary,
    ...Object.keys(files).map((path) => join(project, path)),
    join(project, 'scripts/work.ts'),
    'scripts/measure-r10-native-runtime-v2.ts',
    'studio/runtime-host/native-project-session.ts',
    'studio/runtime-host/adapters/native-runtime-client.ts',
    'studio/compiler/native-project-loader.ts',
    'Cargo.lock',
    'crates/engine-world/src/native_components.rs',
    'crates/engine-script-quickjs/src/world_bindings/binding.rs',
    'docs/testing/R10-NATIVE-MEASUREMENT-v2.json',
  ].map((path) => [
    path,
    createHash('sha256').update(readFileSync(path)).digest('hex'),
  ]),
);
writeFileSync(
  join(output, 'result.json'),
  JSON.stringify(
    {
      acceptanceId: 'P59-02',
      qualification: 'NOT_RUN',
      correctness: 'PASS',
      metric:
        'host-observed one-Tick request round-trip milliseconds including component projection',
      sampling: { warmupSeconds: 10, sampleSeconds: 60, repetitions: 3 },
      fixtureRevision: 'native-measurement/2',
      limitations:
        'RTT is not simulation CPU time. No hardware qualification, transport/read counters or lifecycle memory qualification are claimed.',
      environment: {
        platform: platform(),
        release: release(),
        cpu: cpus()[0]?.model,
        node: process.version,
        power: 'NOT_CAPTURED',
        backgroundLoad: 'NOT_CAPTURED',
        osFileCache: 'UNCONTROLLED',
      },
      hashes,
      runs,
    },
    null,
    2,
  ),
);

console.log('Native measurement evidence:', output);
