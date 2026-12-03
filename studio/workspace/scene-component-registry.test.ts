import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ComponentDescriptor } from '../capabilities/capability-registry.ts';
import { sceneProjectComponents } from './scene-component-registry.ts';
import { StudioCommandRegistry } from './studio-command-registry.ts';

void test('normal discovery, editing and diagnostics follow the selected scene registry', t => {
  const root = mkdtempSync(join(tmpdir(), 'studio-component-registries-'));
  cpSync('fixtures/authoring/pong-2d', root, {recursive: true});
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const put = (path: string, data: unknown) => writeFileSync(join(root, path), JSON.stringify(data));
  const read = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));
  const registry = new StudioCommandRegistry({projectRoot: root, kernelCliPath: join(root, 'unused')});
  t.after(() => registry.dispose());
  const entry = 'scenes/main.game.json', chapter = 'scenes/chapter.game.json', unbound = 'scenes/draft.game.json';
  const entryRegistry = 'scripts/entry-fields.json', chapterRegistry = 'scripts/chapter-fields.config';
  const type = 'game:meter', objectId = 'game:subject', componentId = 'game:meter-01';
  const declarations = (field: string) => ({
    schemaVersion: '2.0.0-alpha.1',
    components: [{type, label: 'Meter', fields: [{name: field, type: 'number', default: 0}]}],
  });
  const makeScene = (id: string) => ({
    schemaVersion: '2.0.0-alpha.1', id, name: id, space: '2d',
    objects: [{id: objectId, name: 'Meter', enabled: true, parentId: null, order: 0, components: []}],
  });
  const primary = {...read('scripts/runtime.json'), scene: entry, registry: entryRegistry};
  const secondary = {...primary, scene: chapter, registry: chapterRegistry};
  put(entryRegistry, declarations('amount'));
  put(chapterRegistry, declarations('rank'));
  put('capabilities/components.json', declarations('draft'));
  put(entry, makeScene('game:main'));
  const chapterScene = makeScene('game:chapter');
  put(chapter, chapterScene);
  put(unbound, makeScene('game:draft'));
  put('scripts/runtime.json', primary);
  put('scripts/chapter.json', secondary);
  put('scripts/scenes.json', {version: 'native-scene-catalog/1', scenes: {'game:chapter': {manifest: 'scripts/chapter.json'}}});
  const fields = (scene?: string) => (registry.execute('component.types', {scene}).data as ComponentDescriptor[])
    .find(c => c.type === type)?.fields.map(f => f.name);
  assert.deepEqual(fields(), ['amount']);
  assert.deepEqual(fields(chapter), ['rank']);
  assert.deepEqual(fields(unbound), ['draft']);
  const saved = registry.readText(entryRegistry);
  const writeRegistry = (content: string) => registry.execute('project.file.write', {path: entryRegistry, baseHash: saved.hash, content});
  assert.throws(() => writeRegistry('{}'), {code: 'COMPONENT_REGISTRY_INVALID'});
  assert.throws(() => writeRegistry(JSON.stringify({...declarations('x'), components: [
    {...declarations('x').components[0], type: 'core:transform2d'},
  ]})), {code: 'COMPONENT_REGISTRY_INVALID'});
  assert.deepEqual(registry.readText(entryRegistry), saved);
  assert.deepEqual(fields(), ['amount']);
  writeRegistry(JSON.stringify(declarations('value')));
  assert.deepEqual(fields(), ['value']);
  registry.execute('history.undo');
  assert.deepEqual(registry.readText(entryRegistry), saved);
  put('scripts/invalid-registry.json', {});
  const savedManifest = registry.readText('scripts/runtime.json');
  assert.throws(() => registry.execute('project.file.write', {path: 'scripts/runtime.json', baseHash: savedManifest.hash,
    content: JSON.stringify({...primary, registry: 'scripts/invalid-registry.json'})}), {code: 'COMPONENT_REGISTRY_INVALID'});
  assert.deepEqual(registry.readText('scripts/runtime.json'), savedManifest);
  registry.execute('scene.component.add', {scene: chapter, objectId, type});
  const added = read(chapter).objects[0].components[0];
  assert.deepEqual(added.data, {rank: 0});
  registry.execute('scene.component.update', {scene: chapter, objectId, componentId: added.id, expectedData: {rank: 0}, data: {rank: 5}});
  assert.deepEqual(read(chapter).objects[0].components[0].data, {rank: 5});
  const old = read(chapter);
  old.objects[0].components = [{...added, id: componentId, data: {}}];
  put(chapter, old);
  const diagnostics = (registry.execute('project.validate', {path: chapter}).data as {diagnostics: {missingFields: string[]}[]}).diagnostics;
  assert.deepEqual(diagnostics.map(d => d.missingFields), [['rank']]);
  put('scripts/chapter.json', {...secondary, scene: entry});
  const bytes = readFileSync(join(root, entry));
  assert.throws(() => fields(entry), {code: 'SCENE_RUNTIME_SOURCE_AMBIGUOUS'});
  assert.throws(() => registry.execute('scene.component.add', {scene: entry, objectId, type}), {code: 'SCENE_RUNTIME_SOURCE_AMBIGUOUS'});
  assert.deepEqual(readFileSync(join(root, entry)), bytes);
  put('scripts/chapter.json', {...secondary, registry: '../outside.json'});
  assert.throws(() => fields(chapter), {code: 'WORKSPACE_PATH_INVALID'});
});

void test('legacy game-project/2 keeps its inline engine declarations compatible with Studio builtins', () => {
  const components = sceneProjectComponents('fixtures/r10/native-render-2d', 'scenes/main.game.json');
  assert.deepEqual(components, []);
});
