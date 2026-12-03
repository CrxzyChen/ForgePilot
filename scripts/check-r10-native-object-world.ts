import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { ProjectManager } from '../studio/project/project-manager.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { prepareNativePlayerPackage } from '../studio/workspace/player-build-service.ts';
type Checkpoint = {
  version: number;
  objects: string[];
  object_metadata: Record<
    string,
    { effective: { enabled: boolean; visible: boolean } }
  >;
};
const hasCode = (code: string) => (error: unknown) =>
  error !== null &&
  typeof error === 'object' &&
  'code' in error &&
  error.code === code;

const evidence = resolve('artifacts/r10-native-object-world-v2');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Object World',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const binary = resolve('target/debug/game-runtime.exe');
const put = (path: string, value: unknown) =>
  writeFileSync(join(project.root, path), JSON.stringify(value));
const scene = {
  schemaVersion: '2.0.0-alpha.1',
  id: 'object-world:scene/main',
  name: 'Main',
  space: '2d',
  objects: ['root', 'child', 'leaf'].map((name, i) => ({
    id: `object-world:${name}`,
    name,
    parentId: i ? `object-world:${i === 1 ? 'root' : 'child'}` : null,
    enabled: true,
    visible: true,
    locked: false,
    order: i,
    components: [
      {
        id: `object-world:${name}-counter`,
        type: 'object-world:counter',
        enabled: true,
        data: { n: 0 },
      },
    ],
  })),
};
put('scenes/main.game.json', scene);
put('capabilities/components.json', {
  schemaVersion: '2.0.0-alpha.1',
  components: [
    {
      type: 'object-world:counter',
      label: 'Counter',
      fields: [{ name: 'n', type: 'number', default: 0 }],
    },
  ],
});
const manifest = JSON.parse(
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
Object.assign(manifest, {
  version: 'game-project/5',
  prefabs: [],
  modules: [{ id: 'object-world:module', source: 'scripts/gameplay.ts' }],
  systems: ['writer', 'reader'].map((name) => ({
    id: `object-world:${name}`,
    module: 'object-world:module',
    export: name,
    writable:
      name === 'writer'
        ? [
            {
              object: 'object-world:root',
              component: 'object-world:root-counter',
            },
          ]
        : [],
    object_namespace: name === 'writer' ? 'object-world' : null,
  })),
});
put('scripts/runtime.json', manifest);
const source = `import {defineSystem} from '@aigame/sdk';
export const writer=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick>=3) return;
 if(!ctx.readObject || !ctx.writeObjectState) throw Error('missing object API');
 const before=ctx.readObject('object-world:root');
 if(ctx.tick===2){ctx.destroy('object-world:root'); if(!ctx.queryObjects().includes('object-world:leaf')) throw Error('early removal'); return;}
 ctx.writeObjectState('object-world:root',{...before.local,enabled:ctx.tick!==0});
 if(ctx.readObject('object-world:root').effective.enabled!==before.effective.enabled) throw Error('early metadata');
 ctx.writeField('object-world:root','object-world:root-counter','/n',ctx.tick+1);
 if(ctx.readField('object-world:root','object-world:root-counter','/n')!==ctx.tick+1) throw Error('delayed field');
}});
export const reader=defineSystem({onFixedUpdate(ctx){
 if(ctx.tick>=2){if(ctx.queryObjects().length!==0) throw Error('subtree remains'); return;}
 const record=ctx.readObject!('object-world:leaf');
 if(record.effective.enabled!==(ctx.tick!==0) || record.effective.visible!==(ctx.tick!==0)) throw Error('inheritance');
 record.local.name='tampered';
 if(ctx.readObject!('object-world:leaf').local.name!=='leaf') throw Error('aliased read');
}});`;
writeFileSync(join(project.root, 'scripts/gameplay.ts'), source);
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
    join(project.root, 'scripts/gameplay.ts'),
  ],
  { encoding: 'utf8', windowsHide: true },
);
assert.equal(typed.status, 0, typed.stdout + typed.stderr);
const session = await NativeProjectSession.open(project.root, binary, {
  observe: true,
});
let restored: NativeProjectSession | undefined;
try {
  const first = await session.advance([[]]);
  assert.equal(first.failure, null);
  const firstWorld = (
    first.ticks[0] as {
      world: { components: unknown[]; object_metadata: unknown[] };
    }
  ).world;
  assert.equal(firstWorld.object_metadata.length, 3);
  assert.equal(
    firstWorld.components.length,
    1,
    'unchanged descendant components must not be copied',
  );
  const checkpoint = (await session.checkpoint()) as Checkpoint;
  assert.equal(checkpoint.version, 4);
  assert.equal(Object.keys(checkpoint.object_metadata).length, 3);
  assert.equal(
    checkpoint.object_metadata['object-world:leaf'].effective.enabled,
    false,
  );
  const broken = structuredClone(checkpoint);
  broken.object_metadata['object-world:leaf'].effective.enabled = true;
  await assert.rejects(
    session.restore(broken),
    hasCode('SDK_OBJECT_CHECKPOINT_INVALID'),
  );
  assert.deepEqual(await session.checkpoint(), checkpoint);
  const noMetadata: Partial<Checkpoint> = structuredClone(checkpoint);
  delete noMetadata.object_metadata;
  noMetadata.version = 3;
  await assert.rejects(
    session.restore(noMetadata),
    hasCode('SDK_OBJECT_MODEL_CONFLICT'),
  );
  assert.deepEqual(await session.checkpoint(), checkpoint);
  restored = await NativeProjectSession.open(project.root, binary, {
    observe: true,
  });
  assert.notEqual(restored.pid, session.pid);
  await restored.restore(checkpoint);
  const continued = await session.advance([[], []]);
  const replayed = await restored.advance([[], []]);
  assert.equal(continued.failure, null);
  assert.equal(replayed.failure, null);
  assert.deepEqual(replayed.ticks, continued.ticks);
  assert.deepEqual(await restored.checkpoint(), await session.checkpoint());
  const final = (await session.checkpoint()) as Checkpoint;
  assert.deepEqual(final.objects, []);
  assert.deepEqual(final.object_metadata, {});
  const empty = await session.advance([[]]);
  assert.equal(empty.failure, null);
  assert.deepEqual(
    (empty.ticks[0] as { world: { object_metadata: unknown[] } }).world
      .object_metadata,
    [],
  );
  const stable = await session.checkpoint();
  const rendered = await NativeProjectSession.open(project.root, binary, {
    render: true,
  });
  try {
    assert.equal(rendered.renderDiagnostic, undefined);
    assert.equal(rendered.renderSnapshot(1, 0)!.payload.drawables.length, 0);
  } finally {
    await rendered.close();
  }
  const packaged = prepareNativePlayerPackage(
    project.root,
    { id: 'object-world:project', name: 'Object World', version: '1.0.0' },
    'scenes/main.game.json',
    'test',
  );
  assert.equal(packaged.scene.objects[1]!.parentId, 'object-world:root');
  scene.objects[0]!.name = 'changed source';
  put('scenes/main.game.json', scene);
  await assert.rejects(
    session.restore(stable),
    hasCode('SDK_REVISION_CONFLICT'),
  );
  assert.deepEqual(await session.checkpoint(), stable);
  scene.objects[0]!.name = 'root';
  for (const [parent, code] of [
    ['object-world:leaf', 'SDK_OBJECT_CYCLE'],
    ['object-world:missing', 'SDK_OBJECT_PARENT_MISSING'],
  ]) {
    scene.objects[0]!.parentId = parent!;
    put('scenes/main.game.json', scene);
    await assert.rejects(
      NativeProjectSession.open(project.root, binary),
      hasCode(code!),
    );
  }
  scene.objects[0]!.parentId = null;
  put('scenes/main.game.json', scene);
  const result = {
    fixtureRevision: 'native-object-world/2',
    result: 'passed',
    checks: [
      'typed installed SDK',
      'source hierarchy',
      'callback metadata boundary',
      'immediate fields',
      'independent reads',
      'inherited flags',
      'corrupt restore atomicity',
      'model mismatch',
      'new process exact replay',
      'subtree deletion',
      'object model render initialization',
      'Player package preserves hierarchy',
      'source revision atomic rejection',
      'cycle and missing parent rejection',
      'only changed metadata and component deltas',
    ],
    checkpoint,
    first,
    continued,
    binaryHash: createHash('sha256').update(readFileSync(binary)).digest('hex'),
    qualification: 'NOT_RUN',
    output,
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({ result: result.result, checks: result.checks, output }),
  );
} finally {
  await restored?.close();
  await session.close();
}
