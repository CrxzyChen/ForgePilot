import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { NativeWorldProjection } from '../studio/presentation/native-world-projection.ts';
import { NativeProjectSession } from '../studio/workspace/project-session-service.ts';
import { ProjectManager } from '../studio/project/project-manager.ts';

const matrix = [1, 0, 0, 1, 0, 0];
const state = (parent: string | null = null) => ({
  local: { name: 'Object', parent, enabled: true, visible: true, order: 0 },
  effective: { enabled: true, visible: true },
  version: 0,
});
const key = { object: 'obj:root', component: 'instance:n' };
const objects = [
  'obj:root',
  'obj:child',
  ...Array.from({ length: 512 }, (_, i) => `obj:static${i}`),
];
const metadata = Object.fromEntries(
  objects.map((id) => [id, state(id === 'obj:child' ? 'obj:root' : null)]),
);
const matrices = Object.fromEntries(objects.map((id) => [id, matrix]));
function initial() {
  const p = new NativeWorldProjection({
    tick: 0,
    objects,
    components: [[key, { component_type: 'fixture:counter', value: { n: 0 } }]],
  });
  p.installObjectState(metadata, matrices);
  return p;
}
function delta(tick: number) {
  return {
    world: {
      tick,
      objects: [] as unknown[],
      components: [] as unknown[],
      types: [] as unknown[],
      object_metadata: [] as unknown[],
      transforms2d: [] as unknown[],
      transform_computations: 0,
    },
  };
}
const valid = delta(1);
valid.world.components = [[key, { n: 7 }]];
valid.world.types = [[key, 'fixture:counter']];
const invalids = [];
const nan = delta(2);
nan.world.transforms2d = [['obj:root', [1, 0, 0, 1, NaN, 0]]];
invalids.push(nan);
const duplicate = delta(2);
duplicate.world.transforms2d = [
  ['obj:root', matrix],
  ['obj:root', matrix],
];
invalids.push(duplicate);
const missing = delta(2);
missing.world.object_metadata = [['obj:child', state('obj:missing')]];
invalids.push(missing);
const cycle = delta(2);
cycle.world.object_metadata = [['obj:root', state('obj:child')]];
invalids.push(cycle);
const partial = delta(2);
const disabled = state();
disabled.local.enabled = false;
disabled.effective = { enabled: false, visible: false };
partial.world.object_metadata = [['obj:root', disabled]];
invalids.push(partial);
const newObject = delta(2);
newObject.world.objects = [['obj:new', true]];
newObject.world.object_metadata = [['obj:new', state()]];
invalids.push(newObject);
const removeParent = delta(2);
removeParent.world.objects = [['obj:root', false]];
removeParent.world.components = [[key, null]];
removeParent.world.types = [[key, null]];
removeParent.world.object_metadata = [['obj:root', null]];
removeParent.world.transforms2d = [['obj:root', null]];
invalids.push(removeParent);
for (const invalid of invalids) {
  const p = initial();
  const before = p.observe([key]);
  const presentation = p.objectPresentation('obj:child');
  assert.throws(() => p.apply([valid, invalid]), {
    code: 'NATIVE_PROJECTION_INVALID',
  });
  assert.deepEqual(p.observe([key]), before);
  assert.deepEqual(p.objectPresentation('obj:child'), presentation);
  assert.equal(p.copiedComponents, 1);
  assert.deepEqual(p.presentationCopies, { records: 514, matrices: 514 });
}
const projection = initial();
const changed = delta(1);
changed.world.transforms2d = [['obj:child', [1, 0, 0, 1, 6, 0]]];
changed.world.transform_computations = 1;
assert.deepEqual(projection.apply([changed]).objectStates, ['obj:child']);
(changed.world.transforms2d[0] as [string, number[]])[1][4] = 999;
const observed = projection.objectPresentation('obj:child')!;
observed.matrix[4] = 888;
observed.metadata.local.name = 'mutated observer';
assert.equal(
  projection.objectPresentation('obj:child')!.metadata.local.name,
  'Object',
);
assert.equal(projection.objectPresentation('obj:child')!.matrix[4], 6);
assert.equal(projection.copiedComponents, 1);
assert.deepEqual(projection.apply([delta(2)]).objectStates, []);
assert.deepEqual(projection.presentationCopies, {
  records: 514,
  matrices: 515,
});
assert.deepEqual(
  projection.objectPresentation('obj:static511')!.matrix,
  matrix,
);
// A change earlier in the batch must also participate in later parent validation.
const batch = initial();
const reparent = delta(1);
reparent.world.object_metadata = [['obj:child', state('obj:static0')]];
const invalidParent = delta(2);
invalidParent.world.object_metadata = [['obj:static0', disabled]];
assert.throws(() => batch.apply([reparent, invalidParent]), {
  code: 'NATIVE_PROJECTION_INVALID',
});
assert.equal(
  batch.objectPresentation('obj:child')!.metadata.local.parent,
  'obj:root',
);

const evidence = resolve('artifacts/r10-native-presentation-state-v1');
mkdirSync(evidence, { recursive: true });
const output = mkdtempSync(join(evidence, 'run-'));
const manager = new ProjectManager({
  templateRoot: resolve('templates'),
  storageDirectory: join(output, 'studio'),
  engineVersion: 'test',
});
const project = manager.createProject({
  parentDirectory: output,
  name: 'Presentation State',
  directoryName: 'project',
  preset: 'empty-2d',
  initializeGit: false,
});
const put = (p: string, v: unknown) =>
  writeFileSync(join(project.root, p), JSON.stringify(v));
const scene = JSON.parse(
  readFileSync(join(project.root, 'scenes/main.game.json'), 'utf8'),
);
scene.objects = ['root', 'child'].map((name, i) => ({
  id: `obj:${name}`,
  name,
  enabled: true,
  visible: true,
  parentId: i ? 'obj:root' : null,
  order: i,
  components: [
    {
      id: 'instance:t',
      type: 'core:transform2d',
      enabled: true,
      data: {
        position: { x: i ? 2 : 0, y: 0 },
        rotation: 0,
        scale: { x: i ? 1 : 2, y: 1 },
      },
    },
  ],
}));
put('scenes/main.game.json', scene);
const manifest = JSON.parse(
  readFileSync(join(project.root, 'scripts/runtime.json'), 'utf8'),
);
Object.assign(manifest, {
  version: 'game-project/5',
  prefabs: [],
  modules: [{ id: 'sys:module', source: 'scripts/gameplay.ts' }],
  systems: [
    {
      id: 'sys:run',
      module: 'sys:module',
      export: 'run',
      writable: [],
      object_namespace: 'obj',
    },
  ],
});
put('scripts/runtime.json', manifest);
writeFileSync(
  join(project.root, 'scripts/gameplay.ts'),
  `import {defineSystem} from '@aigame/sdk';export const run=defineSystem({onFixedUpdate(ctx){if(ctx.tick===0)ctx.writeField('obj:root','instance:t','/position/x',10);else if(ctx.tick===1)ctx.writeObjectState!('obj:root',{...ctx.readObject!('obj:root').local,visible:false});else ctx.destroy('obj:root');}});`,
);
const binary = resolve('target/debug/game-runtime.exe');
const session = await NativeProjectSession.open(project.root, binary, {
  observe: true,
});
let restored: NativeProjectSession | undefined;
try {
  assert.equal(session.objectPresentation('obj:child')!.matrix[4], 4);
  assert.equal((await session.advance([[]])).failure, null);
  assert.equal(session.objectPresentation('obj:child')!.matrix[4], 14);
  const checkpoint = await session.checkpoint();
  restored = await NativeProjectSession.open(project.root, binary, {
    observe: true,
  });
  await restored.restore(checkpoint);
  assert.deepEqual(
    restored.objectPresentation('obj:child'),
    session.objectPresentation('obj:child'),
  );
  assert.equal((await session.advance([[]])).failure, null);
  assert.equal(
    session.objectPresentation('obj:child')!.metadata.effective.visible,
    false,
  );
  assert.equal(session.objectPresentation('obj:child')!.matrix[4], 14);
  assert.equal((await session.advance([[]])).failure, null);
  assert.equal(session.objectPresentation('obj:child'), null);
  const result = {
    fixtureRevision: 'native-presentation-state/1',
    result: 'passed',
    invalidBatches: invalids.length + 1,
    staticObjects: 512,
    copyCounts: projection.presentationCopies,
    checks: [
      'atomic component and presentation rollback',
      'independent matrix copies',
      'no component copying for transform update',
      'initial native matrices',
      'native restore matrices',
      'inherited visibility',
      'subtree removal',
    ],
    sourceHashes: Object.fromEntries(
      [
        'studio/presentation/native-object-projection.ts',
        'studio/presentation/native-world-projection.ts',
        'studio/runtime-host/native-project-session.ts',
        'scripts/check-r10-native-presentation-state.ts',
      ].map((p) => [
        p,
        createHash('sha256').update(readFileSync(p)).digest('hex'),
      ]),
    ),
    binaryHash: createHash('sha256').update(readFileSync(binary)).digest('hex'),
    rendering: 'NOT_IMPLEMENTED',
    qualification: 'NOT_RUN',
    output,
  };
  writeFileSync(join(output, 'result.json'), JSON.stringify(result, null, 2));
  writeFileSync(join(evidence, 'result.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify({
      result: result.result,
      invalidBatches: result.invalidBatches,
      output,
    }),
  );
} finally {
  await restored?.close();
  await session.close();
}
