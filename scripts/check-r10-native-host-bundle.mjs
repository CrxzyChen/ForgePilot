import assert from 'node:assert/strict';
import { build } from 'vite';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = resolve('artifacts/r10-native-host-bundle-v1');
mkdirSync(base, { recursive: true });
const output = mkdtempSync(join(base, 'run-'));
for (const [entry, dir, file] of [
  [
    'studio/workspace/runtime-session-worker.ts',
    'native-session-worker',
    'worker.js',
  ],
  ['studio/workspace/session-host-service.ts', 'host', 'host.js'],
]) {
  await build({
    configFile: false,
    logLevel: 'warn',
    build: {
      outDir: join(output, dir),
      emptyOutDir: false,
      target: 'node22',
      lib: { entry: resolve(entry), formats: ['es'], fileName: () => file },
      rolldownOptions: {
        external: (id) => id === 'typescript' || id.startsWith('node:'),
      },
    },
  });
}
const { NativeSessionHost } = await import(
  pathToFileURL(join(output, 'host/host.js')).href
);
const root = resolve('fixtures/r10/native-render-2d'),
  binary = resolve('target/debug/game-runtime.exe');
const runs = [];
try {
  for (let i = 0; i < 4; i++) {
    const componentObservation =
      i >= 2 ? 'presentation-components/1' : undefined;
    const host = await NativeSessionHost.open(root, binary, {
      render: true,
      seed: 7,
      componentObservation,
    });
    try {
      assert.equal(host.tick, 0);
      assert.equal(host.seed, 7);
      const saved = await host.checkpoint(),
        initial = host.renderSnapshot(0, 0).payload;
      const summary = await host.advanceSummary([
        [{ action: 'input:move', phase: 'value', value: 1 }],
      ]);
      assert.equal(summary.committedTicks, 1);
      assert.equal(summary.failure, null);
      assert.equal(summary.component_observation, componentObservation);
      assert.notDeepEqual(host.renderSnapshot(0, 1).payload, initial);
      await host.restore(saved);
      assert.deepEqual(await host.checkpoint(), saved);
      assert.deepEqual(host.renderSnapshot(0, 2).payload, initial);
      const full = await host.advance([[]]);
      assert.equal(full.ticks.length, 1);
      assert.equal(full.failure, null);
      const keys = [
        { object: 'fixture:actor', component: 'instance:transform' },
      ];
      const { version, ...observation } = await host.observeNative(keys);
      assert.equal(version, 'native-component-observation/1');
      if (componentObservation) {
        await assert.rejects(host.observe(keys), {
          code: 'NATIVE_OBSERVATION_PARTIAL',
        });
        assert.equal(observation.components[0].objectExists, true);
      } else assert.deepEqual(observation, await host.observe(keys));
      const objectObservation = await host.observeObjectsNative([
        'fixture:actor',
      ]);
      assert.deepEqual(
        objectObservation.objects[0].presentation,
        await host.objectPresentation('fixture:actor'),
      );
      runs.push({
        pid: host.pid,
        tick: host.tick,
        seed: host.seed,
        componentObservation,
      });
    } finally {
      await host.close();
    }
    assert.deepEqual(host.residency, { worker: 0, native: 0, requests: 0 });
  }
  assert.equal(new Set(runs.map((run) => run.pid)).size, 4);
  const files = [
    'studio/resource-validation/native-object-observation.ts',
    'studio/resource-validation/native-component-observation.ts',
    'studio/resource-validation/native-component-value.ts',
    'studio/runtime-host/native-session-host.ts',
    'studio/runtime-host/native-pipe-chunk.ts',
    'studio/workspace/runtime-session-worker.ts',
    'studio/workspace/session-host-service.ts',
    'studio/runtime-host/worker-native-process.ts',
    'studio/compiler/native-project-loader.ts',
    'studio/compiler/native-definition-cache.ts',
    'studio/runtime-host/native-project-session.ts',
    'scripts/check-r10-native-host-bundle.mjs',
    binary,
    join(output, 'host/host.js'),
    join(output, 'native-session-worker/worker.js'),
  ];
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        correctness: 'PASS',
        qualification: 'NOT_RUN',
        scope:
          'Isolated Vite host/worker bundles; not Studio installation or standalone Player qualification',
        checks: [
          'fresh world after worker reuse',
          'summary input movement',
          'checkpoint restore',
          'full advance',
          'native component observation matches mirrored committed state',
          'child cleanup',
        ],
        runs,
        hashes: Object.fromEntries(
          files.map((f) => [
            f,
            createHash('sha256').update(readFileSync(f)).digest('hex'),
          ]),
        ),
      },
      null,
      2,
    ),
  );
  console.log('PASS native host/worker bundle', output);
} finally {
  await NativeSessionHost.shutdownIdleWorkers();
}
