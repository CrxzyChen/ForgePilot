import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { prefabInstanceSource, SceneAuthoringService } from './scene-authoring-service.ts';
import {
  compileNativePrefabs,
  parseNativePrefab,
} from '../compiler/native-prefab-loader.ts';
import { validateNativeAuthoringSource } from './native-authoring-source-validation.ts';
import type {
  PrefabDocument,
  SceneObjectDocument,
} from '../contracts/scene-documents.ts';

const object = (name: string, parent: string | null): SceneObjectDocument => ({
  id: `test:object/${name}`,
  name,
  enabled: true,
  parentId: parent && `test:object/${parent}`,
  order: 0,
  components: [
    {
      id: `test:component/${name}`,
      type: 'test:data',
      enabled: true,
      data: { text: 'test:object/branch', position: { x: 2, y: 3, z: 4 } },
    },
  ],
});
const prefab = (): PrefabDocument => ({
  schemaVersion: '2.0.0-alpha.1',
  id: 'test:prefab/example',
  name: 'example',
  objects: [object('leaf', 'branch'), object('branch', null)],
  rootObjectIds: ['test:object/branch'],
});
function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'c05-subtree-'));
  for (const p of ['scenes', 'scripts', 'prefabs', 'capabilities']) mkdirSync(join(root, p));
  for (const p of ['project.aigame.json', 'scripts/runtime.json'])
    copyFileSync(resolve('fixtures/authoring/collect-room-3d', p), join(root, p));
  writeFileSync(join(root, 'capabilities/components.json'), JSON.stringify({
    schemaVersion: '2.0.0-alpha.1',
    components: [{type: 'test:data', label: 'Data', fields: [
      {name: 'text', type: 'string', default: ''},
      {name: 'position', type: 'vec3', default: {x: 0, y: 0, z: 0}},
    ]}],
  }));
  const scene = {
    schemaVersion: '2.0.0-alpha.1',
    id: 'test:scene/main',
    name: 'Nested',
    space: '3d',
    objects: [
      object('leaf', 'branch'),
      object('parent', null),
      object('branch', 'parent'),
      object('other', null),
    ],
  };
  const scenePath = join(root, 'scenes/main.game.json');
  writeFileSync(scenePath, JSON.stringify(scene));
  const service = new SceneAuthoringService(root);
  const create = (objectIds: unknown) =>
    service.mutate('prefab.create', {
      scene: 'scenes/main.game.json',
      objectId: 'test:object/branch',
      objectIds,
      name: 'Reusable',
      path: 'prefabs/new.prefab.json',
    });
  return { root, scene, scenePath, service, create };
}
void test('nested subtree detaches only external parent, preserving source order, components and local values', () => {
  const f = fixture();
  const before = readFileSync(f.scenePath, 'utf8');
  const p = parseNativePrefab(
    f.create(['test:object/branch']).after[0].content!,
    true,
  );
  assert.deepEqual(p.rootObjectIds, ['test:object/branch']);
  assert.deepEqual(
    p.objects.map((o) => o.id),
    ['test:object/leaf', 'test:object/branch'],
  );
  assert.equal(p.objects[1].parentId, null);
  assert.deepEqual(p.objects[0], f.scene.objects[0]);
  assert.deepEqual(p.objects[1].components, f.scene.objects[2].components);
  assert.equal(readFileSync(f.scenePath, 'utf8'), before);
});
void test('ancestor and descendant selection forms one root; unrelated branches form ordered multiple roots', () => {
  const f = fixture();
  const a = parseNativePrefab(
    f.create(['test:object/branch', 'test:object/parent']).after[0].content!,
    true,
  );
  assert.deepEqual(a.rootObjectIds, ['test:object/parent']);
  assert.equal(a.objects.length, 3);
  const b = parseNativePrefab(
    f.create(['test:object/other', 'test:object/branch']).after[0].content!,
    true,
  );
  assert.deepEqual(b.rootObjectIds, [
    'test:object/branch',
    'test:object/other',
  ]);
});
void test('bad selections fail without candidate or source mutation', () => {
  const f = fixture();
  const before = readFileSync(f.scenePath, 'utf8');
  for (const ids of [
    [],
    null,
    ['test:object/absent'],
    ['test:object/branch', 1],
    ['test:object/branch', 'test:object/branch'],
    {},
  ])
    assert.throws(() => f.create(ids), { code: 'PREFAB_SELECTION_INVALID' });
  assert.equal(readFileSync(f.scenePath, 'utf8'), before);
});
void test('shared compiler and authoring reject orphan, cycle, wrong roots, duplicate objects and malformed JSON', () => {
  const f = fixture();
  const invalid: string[] = ['{'];
  for (const mutation of [
    (p: PrefabDocument) => {
      p.objects[0].parentId = 'test:object/absent';
    },
    (p: PrefabDocument) => {
      p.objects.push(object('a', 'b'), object('b', 'a'));
    },
    (p: PrefabDocument) => {
      p.rootObjectIds.push('test:object/leaf');
    },
    (p: PrefabDocument) => {
      p.objects.push(p.objects[0]);
    },
  ]) {
    const p = prefab();
    mutation(p);
    invalid.push(JSON.stringify(p));
  }
  for (const source of invalid) {
    assert.throws(
      () => compileNativePrefabs(['prefabs/x.prefab.json'], () => source, true),
      { code: 'NATIVE_PREFAB_INVALID' },
    );
    assert.throws(
      () =>
        validateNativeAuthoringSource(f.root, 'prefabs/x.prefab.json', source),
      { code: 'NATIVE_PREFAB_INVALID' },
    );
  }
});
void test('existing metadata selection and catalog/byte/object/component budgets remain enforced', () => {
  const source = JSON.stringify(prefab());
  assert.throws(() => parseNativePrefab(source), {
    code: 'NATIVE_PREFAB_SEMANTICS_UNSUPPORTED',
  });
  assert.throws(
    () => parseNativePrefab(' '.repeat(8 * 1024 * 1024 + 1), true),
    { code: 'NATIVE_PREFAB_LIMIT' },
  );
  assert.throws(
    () =>
      compileNativePrefabs(
        Array.from({ length: 257 }, (_, i) => `${i}`),
        () => source,
        true,
      ),
    { code: 'NATIVE_PREFAB_INVALID' },
  );
  assert.throws(() => compileNativePrefabs(['a', 'b'], () => source, true), {
    code: 'NATIVE_PREFAB_INVALID',
  });
  const many = prefab();
  many.objects = Array.from({ length: 257 }, (_, i) => object(`n${i}`, null));
  assert.throws(() => parseNativePrefab(JSON.stringify(many), true), {
    code: 'NATIVE_PREFAB_INVALID',
  });
  const components = prefab();
  components.objects[0].components = Array(257).fill(
    components.objects[0].components[0],
  );
  assert.throws(() => parseNativePrefab(JSON.stringify(components), true), {
    code: 'NATIVE_PREFAB_INVALID',
  });
});
void test('instantiate remaps internal hierarchy and component IDs deterministically, root marker only; no arbitrary string rewrite', () => {
  const f = fixture();
  writeFileSync(
    join(f.root, 'prefabs/a.prefab.json'),
    JSON.stringify(prefab()),
  );
  const args = {
    scene: 'scenes/main.game.json',
    path: 'prefabs/a.prefab.json',
    parentId: 'test:object/parent',
  };
  const first = f.service.mutate('prefab.instantiate', args),
    again = f.service.mutate('prefab.instantiate', args);
  assert.deepEqual(first, again);
  const added = JSON.parse(first.after[0].content!).objects.slice(
    f.scene.objects.length,
  ) as SceneObjectDocument[];
  assert.equal(added[0].parentId, added[1].id);
  assert.equal(added[1].parentId, 'test:object/parent');
  assert.equal(added[0].components.length, 1);
  assert.equal(added[1].components.length, 2);
  assert.equal(added[1].components[1].type, 'core:prefab-instance');
  assert.deepEqual(
    added[0].components[0].data,
    prefab().objects[0].components[0].data,
  );
  assert.notEqual(
    added[0].components[0].id,
    prefab().objects[0].components[0].id,
  );
  assert.throws(
    () =>
      f.service.mutate('prefab.instantiate', {
        ...args,
        parentId: 'test:object/absent',
      }),
    { code: 'SCENE_OBJECT_NOT_FOUND' },
  );
});
void test('invalid source cannot instantiate or evade validation through a different suffix', () => {
  const f = fixture();
  const p = prefab();
  p.objects[0].parentId = 'test:object/missing';
  writeFileSync(join(f.root, 'prefabs/bad.prefab.json'), JSON.stringify(p));
  assert.throws(
    () =>
      f.service.mutate('prefab.instantiate', {
        path: 'prefabs/bad.prefab.json',
      }),
    { code: 'NATIVE_PREFAB_INVALID' },
  );
  assert.throws(
    () => f.service.mutate('prefab.instantiate', { path: 'prefabs/bad.json' }),
    { code: 'PREFAB_PATH_INVALID' },
  );
  assert.throws(
    () =>
      f.service.mutate('prefab.create', {
        objectId: 'test:object/branch',
        path: 'prefabs/bad.json',
        name: 'bad',
      }),
    { code: 'PREFAB_PATH_INVALID' },
  );
});

void test('instantiate checks each descendant against the destination registry before returning a scene change', () => {
  const f = fixture();
  const target = 'scenes/chapter.game.json', path = 'prefabs/branch.prefab.json';
  const registryPath = 'scripts/chapter.fields';
  const put = (path: string, value: unknown) => writeFileSync(join(f.root, path), JSON.stringify(value));
  const runtime = JSON.parse(readFileSync(join(f.root, 'scripts/runtime.json'), 'utf8'));
  put(target, {...f.scene, id: 'test:scene/chapter', objects: []});
  put('scripts/chapter.json', {...runtime, scene: target, registry: registryPath});
  put('scripts/scenes.json', {version: 'native-scene-catalog/1', scenes: {'test:scene/chapter': {manifest: 'scripts/chapter.json'}}});
  put(registryPath, {schemaVersion: '2.0.0-alpha.1', components: [{
    type: 'test:data', label: 'Chapter score',
    fields: [{name: 'amount', type: 'number', default: 3, constraints: {minimum: 1, maximum: 5}}],
  }]});
  const source = prefab();
  // Put the valid root first so that a late error exercises a partial subtree.
  source.objects.reverse();
  const root = source.objects[0]!, child = source.objects[1]!;
  root.components[0]!.data = {amount: 1};
  child.enabled = false;
  const component = child.components[0]!;
  const unchanged = readFileSync(join(f.root, target));
  const run = () => f.service.mutate('prefab.instantiate', {path, scene: target});
  for (const [type, data, code] of [
    ['test:data', {rank: 1}, 'COMPONENT_FIELD_UNKNOWN'],
    ['test:data', {}, 'COMPONENT_FIELD_REQUIRED'],
    ['test:data', {amount: '3'}, 'COMPONENT_FIELD_INVALID'],
    ['test:data', {amount: 6}, 'COMPONENT_FIELD_INVALID'],
    ['test:unregistered', {}, 'COMPONENT_TYPE_UNAVAILABLE'],
  ] as const) {
    component.type = type;
    component.data = data;
    put(path, source);
    assert.throws(run, {code, details: {
      scene: target, prefab: path, registry: registryPath, objectId: child.id,
      componentId: component.id, componentType: type,
      ...(type === 'test:data' ? {targetFields: [{name: 'amount', type: 'number'}]} : {}),
    }});
    assert.deepEqual(readFileSync(join(f.root, target)), unchanged);
  }
  component.type = 'test:data';
  component.data = {amount: 5};
  put(path, source);
  const scene = JSON.parse(run().after[0]!.content!);
  assert.deepEqual(scene.objects.map((o: SceneObjectDocument) => o.components[0]!.data), [{amount: 1}, {amount: 5}]);
  assert.equal(scene.objects[1].parentId, scene.objects[0].id);
});

void test('saving a selection as a new Prefab detaches old instance links throughout its subtree', () => {
  const f = fixture();
  const base = 'prefabs/base.prefab.json';
  for (const item of f.scene.objects) {
    item.prefab = base;
    item.components.push({
      id: item.id + '/marker', type: 'core:prefab-instance', enabled: true,
      data: { path: base, sourceObjectId: item.id },
    });
  }
  const sceneSource = JSON.stringify(f.scene);
  writeFileSync(f.scenePath, sceneSource);
  const saved = JSON.parse(f.create(['test:object/branch']).after[0].content!) as PrefabDocument;
  assert.equal(saved.objects.length, 2);
  for (const item of saved.objects) {
    assert.equal(item.prefab, undefined);
    assert.deepEqual(item.components, f.scene.objects.find(o => o.id === item.id)!.components.slice(0, 1));
  }
  assert.equal(readFileSync(f.scenePath, 'utf8'), sceneSource);

  // Simulate a template from an older Studio that serialized the previous owner.
  for (const item of saved.objects) {
    item.prefab = base;
    item.components.push(f.scene.objects.find(o => o.id === item.id)!.components[1]);
  }
  const variant = 'prefabs/new.prefab.json';
  writeFileSync(join(f.root, variant), JSON.stringify(saved));
  const instantiation = f.service.mutate('prefab.instantiate', {path: variant});
  const added: SceneObjectDocument[] = JSON.parse(instantiation.after[0].content!).objects.slice(f.scene.objects.length);
  assert.deepEqual(added.map(item => item.prefab), [variant, variant]);
  assert.deepEqual(added.map(item => item.components.filter(c => c.type === 'core:prefab-instance').length), [0, 1]);
  assert.equal(prefabInstanceSource(added[1]).sourceObjectId, 'test:object/branch');
});

void test('old instance markers select the displayed owner independently of array order; ambiguous writes fail closed', () => {
  const item = object('root', null);
  const prior = {id: 'test:marker/prior', type: 'core:prefab-instance', enabled: true,
    data: {path: 'prefabs/prior.prefab.json', sourceObjectId: 'test:object/prior'}};
  const current = {id: 'test:marker/current', type: 'core:prefab-instance', enabled: true,
    data: {path: 'prefabs/current.prefab.json', sourceObjectId: 'test:object/current'}};
  item.components.push(prior);
  assert.equal(prefabInstanceSource(item).marker.id, prior.id);
  item.components.push(current);
  assert.throws(() => prefabInstanceSource(item), {code: 'PREFAB_INSTANCE_SOURCE_CONFLICT'});
  item.prefab = current.data.path;
  assert.equal(prefabInstanceSource(item).marker.id, current.id);
  item.components.reverse();
  assert.equal(prefabInstanceSource(item).marker.id, current.id);
  item.prefab = 'prefabs/missing.prefab.json';
  assert.throws(() => prefabInstanceSource(item), {code: 'PREFAB_INSTANCE_SOURCE_CONFLICT'});
  item.prefab = current.data.path;
  item.components.push({...prior, data: {...prior.data, path: current.data.path}});
  assert.throws(() => prefabInstanceSource(item), {code: 'PREFAB_INSTANCE_SOURCE_CONFLICT'});
});

