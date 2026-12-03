import assert from 'node:assert/strict';
import { prepareNativeProjectDefinition } from '../studio/compiler/native-project-loader.ts';
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { StudioCommandRegistry } from '../studio/workspace/studio-command-registry.ts';
import { StudioGameBuildService } from '../studio/workspace/studio-game-build-service.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { type NativeInput } from '../studio/contracts/session-data.ts';
import type { SceneDocument } from '../studio/contracts/scene-documents.ts';
import { nativeRuntimeEvidenceSources } from './r10/native-runtime-sources.ts';

const evidence = resolve('artifacts/r10-native-composed-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const binary = resolve('target/debug/game-runtime.exe');
const playerBinary = resolve('target/debug/ai-game-player.exe');
const sourceFiles = [
  ...nativeRuntimeEvidenceSources(),
  binary,
  playerBinary,
  'target/debug/kernelctl.exe',
  'target/debug/game-runtime.exe',
  'crates/player/Cargo.toml',
  'fixtures/r10/native-composed/gameplay.ts',
  'scripts/check-r10-native-composed.ts',
  'docs/testing/R10-NATIVE-COMPOSED-v3.json',
  'docs/testing/R10-NATIVE-PREFAB-v1.json',
  ...[
    'crates/player/src',
    'templates',
    'studio/project',
    'studio/workspace',
  ].flatMap((directory) =>
    readdirSync(directory, { recursive: true })
      .filter(
        (file): file is string =>
          typeof file === 'string' && /\.(rs|wgsl|ts|js|json|md)$/u.test(file),
      )
      .map((file) => join(directory, file)),
  ),
];
const fingerprint = (files: string[]) =>
  Object.fromEntries(
    [...new Set(files.map((file) => resolve(file)))]
      .sort()
      .map((path) => [
        path,
        createHash('sha256').update(readFileSync(path)).digest('hex'),
      ]),
  );
const hashes = fingerprint(sourceFiles);
writeFileSync(
  join(output, 'source-hashes.json'),
  JSON.stringify(hashes, null, 2),
);
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: '0.4.0-preview.1',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Native Suite',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const registry = new StudioCommandRegistry({
  projectRoot: project.root,
  kernelCliPath: resolve('target/debug/kernelctl.exe'),
  worldRuntimePath: resolve('target/debug/game-runtime.exe'),
});
const put = (path: string, value: unknown) =>
  writeFileSync(join(project.root, path), JSON.stringify(value));
put('capabilities/components.json', {
  schemaVersion: '2.0.0-alpha.1',
  components: [
    {
      type: 'native-suite:counter',
      label: 'Counter',
      fields: [{ name: 'n', type: 'number', default: 0 }],
    },
  ],
});
for (const name of ['actor', 'protected', 'camera']) {
  registry.execute('scene.object.create', { id: `native-suite:${name}`, name });
  registry.execute('scene.component.add', {
    objectId: `native-suite:${name}`,
    type: name === 'camera' ? 'render:camera2d' : 'native-suite:counter',
  });
}
registry.execute('scene.component.add', {
  objectId: 'native-suite:actor',
  type: 'render:shape2d',
});
registry.execute('scene.component.add', {
  objectId: 'native-suite:actor',
  type: 'core:metadata',
  data: { tags: 'neutral-fixture' },
});
registry.execute('prefab.create', {
  objectId: 'native-suite:actor',
  objectIds: ['native-suite:actor'],
  name: 'Actor',
  path: 'prefabs/actor.prefab.json',
});
const instance = registry.execute('prefab.instantiate', {
  path: 'prefabs/actor.prefab.json',
}).data as { objectIds: string[] };
assert.equal(instance.objectIds.length, 1);
const scene = JSON.parse(
  readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
) as SceneDocument;
function component(object: string, type: string) {
  return scene.objects
    .find((o) => o.id === `native-suite:${object}`)!
    .components.find((c) => c.type === type)!.id;
}
const counter = component('actor', 'native-suite:counter'),
  transform = component('actor', 'core:transform2d');
const source = readFileSync('fixtures/r10/native-composed/gameplay.ts', 'utf8')
  .replaceAll('REPLACE:COUNTER', counter)
  .replaceAll('REPLACE:TRANSFORM', transform)
  .replaceAll(
    'REPLACE:PROTECTED',
    component('protected', 'native-suite:counter'),
  );
const sourcePath = join(project.root, 'scripts/gameplay.ts');
writeFileSync(sourcePath, source);
const typed = spawnSync(
  process.execPath,
  [
    resolve('node_modules/typescript/bin/tsc'),
    '--noEmit',
    '--strict',
    '--skipLibCheck',
    '--target',
    'es2022',
    '--module',
    'commonjs',
    join(project.root, 'scripts/game-sdk.d.ts'),
    sourcePath,
  ],
  { encoding: 'utf8', timeout: 30000, windowsHide: true },
);
assert.equal(typed.status, 0, typed.stdout + typed.stderr);
const manifest = JSON.parse(
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
manifest.version = 'game-project/4';
manifest.prefabs = ['prefabs/actor.prefab.json'];
manifest.modules = [
  { id: 'native-suite:module', source: 'scripts/gameplay.ts' },
];
manifest.systems = [
  {
    id: 'native-suite:producer',
    module: 'native-suite:module',
    export: 'producer',
    writable: [{ object: 'native-suite:actor', component: counter }],
    object_namespace: 'native-suite',
  },
  {
    id: 'native-suite:consumer',
    module: 'native-suite:module',
    export: 'consumer',
    writable: [{ object: 'native-suite:actor', component: transform }],
    object_namespace: null,
  },
];
put('scripts/runtime.json', manifest);
const fixtureFiles = readdirSync(project.root, { recursive: true })
  .filter(
    (file): file is string =>
      typeof file === 'string' && /\.(ts|json|md)$/u.test(file),
  )
  .map((file) => join(project.root, file));
const fixtureHashes = fingerprint(fixtureFiles);
writeFileSync(
  join(output, 'fixture-hashes.json'),
  JSON.stringify(fixtureHashes, null, 2),
);
assert.equal(manager.doctor().ok, true);
registry.dispose();
const frames: NativeInput[][] = Array.from({ length: 32 }, (_, tick) =>
  tick === 0 || tick === 4
    ? [
        {
          action: 'input:move-right',
          phase: 'value',
          value: tick === 0 ? 2 : 0,
        },
      ]
    : [],
);
type Checkpoint = {
  tick: number;
  objects: string[];
  components: Array<
    [{ object: string; component: string }, { value: Record<string, unknown> }]
  >;
  state: {
    random: number;
    systems: Record<string, unknown>;
    pending_events: unknown[];
  };
};
const runs: Array<{
  mode: string;
  pid: number | undefined;
  checkpoint: Checkpoint;
  deltas: unknown[];
  session: string;
  processes: Array<{ pid: number; session: string; startTick: number }>;
}> = [];
let expected: Checkpoint | undefined;
try {
  for (let repetition = 0; repetition < 3; repetition++)
    for (const mode of ['single', 'batch', 'restore']) {
      let session = await NativeProjectSession.open(project.root, binary, {
        observe: true,
        render: true,
      });
      const deltas: unknown[] = [];
      const processes: Array<{
        pid: number;
        session: string;
        startTick: number;
      }> = [];
      try {
        assert.ok(session.pid);
        processes.push({
          pid: session.pid,
          session: session.observe([]).session,
          startTick: 0,
        });
        for (let tick = 0; tick < 32;) {
          if (mode === 'restore' && tick === 16) {
            const saved = await session.checkpoint(),
              old = session.observe([]).session;
            await session.close();
            session = await NativeProjectSession.open(project.root, binary, {
              observe: true,
              render: true,
            });
            await session.restore(saved);
            assert.notEqual(session.observe([]).session, old);
            assert.ok(session.pid);
            assert.notEqual(session.pid, processes[0]!.pid);
            processes.push({
              pid: session.pid,
              session: session.observe([]).session,
              startTick: 16,
            });
          }
          const count = mode === 'single' ? 1 : 8;
          const result = await session.advance(
            frames.slice(tick, tick + count),
          );
          assert.equal(result.failure, null, JSON.stringify(result.failure));
          deltas.push(...result.ticks);
          tick += count;
        }
        const checkpoint = (await session.checkpoint()) as Checkpoint;
        assert.equal(checkpoint.tick, 32);
        const prefabObject = scene.objects.find(
          (o) => o.id === instance.objectIds[0],
        )!;
        for (const c of prefabObject.components) {
          assert.deepEqual(
            checkpoint.components.find(
              ([key]) =>
                key.object === prefabObject.id && key.component === c.id,
            )![1].value,
            c.data,
          );
        }
        assert(
          prefabObject.components.some(
            (c) => c.type === 'core:prefab-instance',
          ),
        );
        assert(prefabObject.components.some((c) => c.type === 'core:metadata'));
        assert.equal(
          checkpoint.objects.includes('native-suite:temporary'),
          false,
        );
        assert.equal(checkpoint.state.systems['native-suite:producer'], 32);
        assert.equal(checkpoint.state.systems['native-suite:consumer'], 31);
        assert.deepEqual(checkpoint.state.pending_events, [
          {
            kind: 'native-suite:count',
            source_system: 'native-suite:producer',
            payload: 31,
          },
        ]);
        let rng = 7;
        for (let i = 0; i < 32; i++)
          rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        assert.equal(checkpoint.state.random, rng);
        assert.deepEqual(
          session
            .renderSnapshot(1, 1)!
            .payload.drawables.find((d) => d.objectId === 'native-suite:actor')!
            .transform2d!.position,
          [31, 0],
        );
        if (expected) {
          assert.deepEqual(checkpoint, expected);
          assert.deepEqual(deltas, runs[0]!.deltas);
        } else expected = checkpoint;
        runs.push({
          mode,
          pid: session.pid,
          session: session.observe([]).session,
          checkpoint,
          deltas,
          processes,
        });
      } finally {
        await session.close();
      }
    }
  assert.equal(new Set(runs.map((r) => r.session)).size, 9);
  const built = await new StudioGameBuildService({
    projectRoot: project.root,
    runtimeExecutablePath: playerBinary,
    engineVersion: '0.4.0-preview.1',
  }).build('development');
  const players = [];
  for (let repetition = 0; repetition < 3; repetition++) {
    const request = join(output, `request-${repetition}.json`),
      observation = join(output, `player-${repetition}.json`);
    writeFileSync(
      request,
      JSON.stringify({
        ticks: 32,
        inputs: [
          { tick: 0, action: 'input:move-right', value: 2 },
          { tick: 4, action: 'input:move-right', value: 0 },
        ],
      }),
    );
    const child = spawnSync(
      join(built.outputDirectory, built.executable),
      [
        '--package',
        join(built.outputDirectory, 'game/player-package.json'),
        '--observe-runtime',
        observation,
        '--request',
        request,
      ],
      {
        cwd: built.outputDirectory,
        encoding: 'utf8',
        windowsHide: true,
        timeout: 30000,
      },
    );
    assert.equal(child.status, 0, child.stdout + child.stderr);
    const observed = JSON.parse(readFileSync(observation, 'utf8'));
    assert.deepEqual(observed.checkpoint, expected);
    assert.equal(observed.work.moduleCompilations, 1);
    assert.equal(observed.work.systemCalls, 95);
    assert.ok(child.pid);
    players.push({ ...observed, processId: child.pid });
  }
  const prefabPath = join(project.root, 'prefabs/actor.prefab.json');
  const originalPrefab = readFileSync(prefabPath, 'utf8');
  const guarded = await NativeProjectSession.open(project.root, binary, {
    observe: true,
  });
  try {
    const before = await guarded.checkpoint();
    const changed = JSON.parse(originalPrefab);
    changed.objects[0].components.find(
      (c: { type: string }) => c.type === 'native-suite:counter',
    ).data.n = 9;
    writeFileSync(prefabPath, JSON.stringify(changed));
    await assert.rejects(guarded.restore(before), {
      code: 'SDK_REVISION_CONFLICT',
    });
    assert.deepEqual(await guarded.checkpoint(), before);
    changed.objects[0].parentId = changed.objects[0].id;
    writeFileSync(prefabPath, JSON.stringify(changed));
    assert.throws(() => prepareNativeProjectDefinition(project.root), {
      code: 'NATIVE_PREFAB_SEMANTICS_UNSUPPORTED',
    });
  } finally {
    writeFileSync(prefabPath, originalPrefab);
    await guarded.close();
  }
  put('scripts/runtime.json', {
    ...manifest,
    version: 'game-project/3',
  });
  assert.throws(() => prepareNativeProjectDefinition(project.root), {
    code: 'NATIVE_PROJECT_FIELD_UNKNOWN',
  });
  put('scripts/runtime.json', manifest);
  // Failed Tick must undo producer state/events/RNG and the consumer's render write.
  writeFileSync(
    sourcePath,
    source.replace(
      '// FAILURE_INJECTION',
      "if(ctx.tick===17) throw Error('injected failure');",
    ),
  );
  const failed = await NativeProjectSession.open(project.root, binary, {
    observe: true,
    render: true,
  });
  let failure;
  try {
    for (let t = 0; t < 16; t += 8)
      assert.equal(
        (await failed.advance(frames.slice(t, t + 8))).failure,
        null,
      );
    assert.equal((await failed.advance([frames[16]!])).failure, null);
    const before = await failed.checkpoint();
    failure = await failed.advance(frames.slice(17, 25));
    assert(failure.failure);
    assert.deepEqual(failure.failure, {
      code: 'SDK_SYSTEM_FAILED',
      detail: 'injected failure',
      source: 'scripts/gameplay.ts',
      system: 'native-suite:consumer',
    });
    assert.equal(failure.ticks.length, 0);
    assert.equal(failure.next_tick, 17);
    assert.deepEqual(await failed.checkpoint(), before);
  } finally {
    await failed.close();
    writeFileSync(sourcePath, source);
  }
  assert.deepEqual(
    fingerprint(sourceFiles),
    hashes,
    'Implementation changed during composed check',
  );
  assert.deepEqual(
    fingerprint(fixtureFiles),
    fixtureHashes,
    'Authored fixture was not restored after fault injection',
  );
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        correctness: 'PASS',
        qualification: 'NOT_RUN',
        output,
        runs,
        players,
        failure,
        hashes,
        fixtureHashes,
        hashesVerified: true,
      },
      null,
      2,
    ),
  );
  console.log(
    'PASS native composed systems: 9 session runs, 3 Player processes, exact replay/restore, scopes, permissions and failed-Tick rollback',
    output,
  );
} catch (error) {
  writeFileSync(
    join(output, 'result.json'),
    JSON.stringify(
      {
        correctness: 'FAIL',
        qualification: 'NOT_RUN',
        output,
        error: String(error),
        runs,
        hashes,
        fixtureHashes,
      },
      null,
      2,
    ),
  );
  throw error;
} finally {
  manager.closeProject();
  registry.dispose();
}
